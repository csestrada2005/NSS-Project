-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: agrega una tabla, 3 disparadores
-- que sólo INSERTAN mensajes/avisos o bloquean cambios, y (si existe el esquema storage) el bucket privado «transcripts».
-- También REEMPLAZA las 2 reglas de storage de «client-files» (mismas condiciones, ahora con CASE para no evaluar uuid en otros buckets).
--
-- CRM de Nebu, Transcripts de videollamadas, 2026-11-02. Ver CRM.md.
--   · Un transcript es texto pegado, un archivo (PDF, texto, markdown, .vtt; 10 MB) o las dos cosas, con título y fecha de la llamada.
--   · Lo sube cualquiera del proyecto (admin, miembros del grupo) o el CLIENTE del proyecto (client_profile_id del deal).
--   · El equipo ve todos. El cliente ve los que ÉL subió y los que el equipo marcó «compartir con el cliente».
--   · Lo edita o borra quien lo subió (el admin, todos). Grupo, autor y archivo no cambian nunca (disparador).
--   · Al subir: mensaje de sistema en el grupo + aviso a los miembros; al compartir con el cliente: aviso al cliente.
--   · El archivo vive en el bucket (ruta <group_id>/<archivo>) y SÓLO se lee si el registro es visible para quien lo pide.

create table public.crm_transcripts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  call_date date not null default current_date,
  body text check (body is null or char_length(body) between 1 and 200000),
  file_path text,
  file_name text check (file_name is null or char_length(file_name) <= 200),
  shared_with_client boolean not null default false,
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (body is not null or file_path is not null)
);
create index crm_transcripts_group_idx on public.crm_transcripts (group_id, call_date desc);
alter table public.crm_transcripts enable row level security;

create policy "crm_transcripts: read" on public.crm_transcripts for select
  using (
    public.crm_role() = 'admin' or public.crm_is_group_member(group_id)
    or (public.crm_is_group_client(group_id) and (shared_with_client or uploaded_by = auth.uid()))
  );
create policy "crm_transcripts: insert" on public.crm_transcripts for insert
  with check (
    uploaded_by = auth.uid()
    and exists (select 1 from public.crm_groups g where g.id = group_id and g.kind = 'project')
    and (public.crm_role() = 'admin' or public.crm_is_group_member(group_id) or public.crm_is_group_client(group_id))
  );
create policy "crm_transcripts: update own" on public.crm_transcripts for update
  using (public.crm_role() = 'admin' or uploaded_by = auth.uid())
  with check (public.crm_role() = 'admin' or uploaded_by = auth.uid());
create policy "crm_transcripts: delete own" on public.crm_transcripts for delete
  using (public.crm_role() = 'admin' or uploaded_by = auth.uid());

-- Grupo, autor y archivo no se cambian (ni siquiera el admin): para otro archivo se borra y se vuelve a subir.
create or replace function public.crm_transcripts_immutable()
returns trigger
language plpgsql
as $$
begin
  if new.group_id is distinct from old.group_id or new.uploaded_by is distinct from old.uploaded_by
     or new.file_path is distinct from old.file_path or new.file_name is distinct from old.file_name then
    raise exception 'group, author and file of a transcript cannot change';
  end if;
  return new;
end;
$$;
drop trigger if exists crm_transcripts_immutable on public.crm_transcripts;
create trigger crm_transcripts_immutable before update on public.crm_transcripts
  for each row execute function public.crm_transcripts_immutable();

-- Al subir: mensaje de sistema en el grupo y aviso a los miembros (menos a quien lo subió); si ya nace compartido, aviso al cliente.
create or replace function public.crm_transcript_uploaded()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare who text; gname text; client uuid;
begin
  select coalesce(nullif(full_name, ''), email, 'Alguien') into who from public.profiles where id = new.uploaded_by;
  select name into gname from public.crm_groups where id = new.group_id;
  insert into public.crm_group_messages (group_id, author_id, kind, body)
  values (new.group_id, null, 'system', who || ' subió el transcript «' || new.title || '».');
  insert into public.notifications (user_id, type, title, body, payload, read)
  select m.profile_id, 'transcript_uploaded', 'Transcript nuevo', gname || ': ' || new.title, jsonb_build_object('group_id', new.group_id), false
  from public.crm_group_members m where m.group_id = new.group_id and m.profile_id <> new.uploaded_by;
  if new.shared_with_client then
    select d.client_profile_id into client from public.crm_groups g join public.deals d on d.id = g.deal_id where g.id = new.group_id;
    if client is not null and client <> new.uploaded_by then
      insert into public.notifications (user_id, type, title, body, payload, read)
      values (client, 'transcript_shared', 'Transcript de tu proyecto', gname || ': ' || new.title, jsonb_build_object('group_id', new.group_id), false);
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists crm_transcript_uploaded on public.crm_transcripts;
create trigger crm_transcript_uploaded after insert on public.crm_transcripts
  for each row execute function public.crm_transcript_uploaded();

-- Al marcarlo «compartir con el cliente» después: aviso al cliente.
create or replace function public.crm_transcript_shared()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare gname text; client uuid;
begin
  if new.shared_with_client and not old.shared_with_client then
    select d.client_profile_id, g.name into client, gname from public.crm_groups g join public.deals d on d.id = g.deal_id where g.id = new.group_id;
    if client is not null and client <> new.uploaded_by then
      insert into public.notifications (user_id, type, title, body, payload, read)
      values (client, 'transcript_shared', 'Transcript de tu proyecto', gname || ': ' || new.title, jsonb_build_object('group_id', new.group_id), false);
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists crm_transcript_shared on public.crm_transcripts;
create trigger crm_transcript_shared after update of shared_with_client on public.crm_transcripts
  for each row execute function public.crm_transcript_shared();

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('transcripts', 'transcripts', false, 10485760, array['application/pdf', 'text/plain', 'text/markdown', 'text/vtt'])
    on conflict (id) do nothing;
    -- Subir/borrar: admin, miembro del grupo o cliente del proyecto (la carpeta es el id del grupo).
    -- CASE y no AND: Postgres no garantiza el orden de un AND, y la conversión a uuid de la carpeta NO debe evaluarse en otros buckets.
    execute $p$create policy "transcripts: insert" on storage.objects for insert to authenticated
      with check (case when bucket_id = 'transcripts' then (public.crm_role() = 'admin'
        or public.crm_is_group_member(((storage.foldername(name))[1])::uuid)
        or public.crm_is_group_client(((storage.foldername(name))[1])::uuid)) else false end)$p$;
    execute $p$create policy "transcripts: delete" on storage.objects for delete to authenticated
      using (case when bucket_id = 'transcripts' then (public.crm_role() = 'admin'
        or public.crm_is_group_member(((storage.foldername(name))[1])::uuid)
        or public.crm_is_group_client(((storage.foldername(name))[1])::uuid)) else false end)$p$;
    -- Leer: sólo si el registro del transcript es visible para quien lo pide (las reglas de la tabla mandan).
    execute $p$create policy "transcripts: read" on storage.objects for select to authenticated
      using (case when bucket_id = 'transcripts' then exists (select 1 from public.crm_transcripts t where t.file_path = storage.objects.name) else false end)$p$;

    -- Mismo endurecimiento para las reglas de «client-files» (20240122), que tenían la conversión a uuid dentro de un AND.
    if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'client-files: insert') then
      drop policy "client-files: insert" on storage.objects;
      drop policy "client-files: read" on storage.objects;
      execute $p$create policy "client-files: insert" on storage.objects for insert to authenticated
        with check (case when bucket_id = 'client-files' then public.crm_is_group_client(((storage.foldername(name))[1])::uuid) else false end)$p$;
      execute $p$create policy "client-files: read" on storage.objects for select to authenticated
        using (case when bucket_id = 'client-files' then (public.crm_role() = 'admin'
          or public.crm_is_group_member(((storage.foldername(name))[1])::uuid)
          or public.crm_is_group_client(((storage.foldername(name))[1])::uuid)) else false end)$p$;
    end if;
  end if;
end $$;
