-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra ni cambia filas existentes.
-- Agrega 3 tablas (versión publicada para el cliente, peticiones de cambio, archivos del cliente), 3 políticas de LECTURA
-- para el cliente en tablas que ya existen (crm_groups, crm_project_updates) y 2 disparadores que sólo INSERTAN
-- mensajes de sistema y avisos. Crea el bucket privado «client-files» si existe el esquema storage.
--
-- CRM de Nebu, bloque 6a (panel del cliente), 2026-11-02. Ver CRM.md.
--   · «Cliente de un grupo» = el client_profile_id del deal que originó el grupo de proyecto. El cliente NO es miembro del grupo
--     y nunca lee el chat interno ni la lista de miembros.
--   · Versión publicada: una foto (HTML ya compilado) por proyecto; la escribe el dev del grupo o el admin al hacer clic en
--     «Publicar para el cliente». El cliente sólo lee la última.

create or replace function public.crm_is_group_client(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.crm_groups g join public.deals d on d.id = g.deal_id
    where g.id = gid and d.client_profile_id = auth.uid()
  )
$$;
grant execute on function public.crm_is_group_client(uuid) to authenticated, service_role;

-- Lo que el cliente puede leer de lo ya existente.
create policy "crm_groups: client read" on public.crm_groups for select
  using (kind = 'project' and public.crm_is_group_client(id));
create policy "crm_project_updates: client read" on public.crm_project_updates for select
  using (public.crm_is_group_client(group_id));

-- 1. Versión publicada.
create table public.crm_client_previews (
  group_id uuid primary key references public.crm_groups(id) on delete cascade,
  forge_project_id uuid not null,
  html text not null check (char_length(html) between 1 and 8000000),
  published_by uuid not null references auth.users(id),
  published_at timestamptz not null default now()
);
create unique index crm_client_previews_project_idx on public.crm_client_previews (forge_project_id);
alter table public.crm_client_previews enable row level security;
create policy "crm_client_previews: read" on public.crm_client_previews for select
  using (public.crm_role() = 'admin' or public.crm_is_group_member(group_id) or public.crm_is_group_client(group_id));
create policy "crm_client_previews: insert" on public.crm_client_previews for insert
  with check (published_by = auth.uid()
    and (public.crm_role() = 'admin' or (public.crm_role() = 'dev' and public.crm_is_group_member(group_id))));
create policy "crm_client_previews: update" on public.crm_client_previews for update
  using (public.crm_role() = 'admin' or (public.crm_role() = 'dev' and public.crm_is_group_member(group_id)))
  with check (published_by = auth.uid()
    and (public.crm_role() = 'admin' or (public.crm_role() = 'dev' and public.crm_is_group_member(group_id))));

-- 2. Peticiones de cambio.
create table public.crm_change_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  author_id uuid not null references auth.users(id),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index crm_change_requests_group_idx on public.crm_change_requests (group_id, created_at desc);
alter table public.crm_change_requests enable row level security;
create policy "crm_change_requests: read" on public.crm_change_requests for select
  using (public.crm_role() = 'admin' or public.crm_is_group_member(group_id) or public.crm_is_group_client(group_id));
create policy "crm_change_requests: write" on public.crm_change_requests for insert
  with check (author_id = auth.uid() and public.crm_is_group_client(group_id));

-- 3. Archivos del cliente (el archivo vive en storage; aquí sólo el registro o el enlace).
create table public.crm_client_files (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  uploader_id uuid not null references auth.users(id),
  kind text not null check (kind in ('file', 'link')),
  name text not null check (char_length(name) between 1 and 200),
  path text check (kind <> 'file' or path is not null),
  url text check (kind <> 'link' or url ~* '^https?://'),
  created_at timestamptz not null default now()
);
create index crm_client_files_group_idx on public.crm_client_files (group_id, created_at desc);
alter table public.crm_client_files enable row level security;
create policy "crm_client_files: read" on public.crm_client_files for select
  using (public.crm_role() = 'admin' or public.crm_is_group_member(group_id) or public.crm_is_group_client(group_id));
create policy "crm_client_files: write" on public.crm_client_files for insert
  with check (uploader_id = auth.uid() and public.crm_is_group_client(group_id));
create policy "crm_client_files: delete" on public.crm_client_files for delete
  using (public.crm_role() = 'admin' or uploader_id = auth.uid());

-- 4. Avisos: petición de cambio y archivo nuevo -> mensaje de sistema en el grupo + aviso a cada miembro.
create or replace function public.crm_client_event_to_group()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare gname text; txt text; ntype text;
begin
  select name into gname from public.crm_groups where id = new.group_id;
  if tg_table_name = 'crm_change_requests' then
    txt := 'El cliente pidió un cambio: ' || new.body; ntype := 'change_request';
  else
    txt := 'El cliente agregó ' || case when new.kind = 'link' then 'un enlace' else 'un archivo' end || ': ' || new.name; ntype := 'client_file';
  end if;
  insert into public.crm_group_messages (group_id, author_id, kind, body) values (new.group_id, null, 'system', txt);
  insert into public.notifications (user_id, type, title, body, payload, read)
  select profile_id, ntype, case when ntype = 'change_request' then 'Cambio pedido por el cliente' else 'Archivo del cliente' end,
         gname, jsonb_build_object('group_id', new.group_id), false
  from public.crm_group_members where group_id = new.group_id;
  return null;
end;
$$;
drop trigger if exists crm_change_request_notify on public.crm_change_requests;
create trigger crm_change_request_notify after insert on public.crm_change_requests
  for each row execute function public.crm_client_event_to_group();
drop trigger if exists crm_client_file_notify on public.crm_client_files;
create trigger crm_client_file_notify after insert on public.crm_client_files
  for each row execute function public.crm_client_event_to_group();

-- 5. Bucket privado (10 MB; PDF, imágenes y texto). Ruta: <group_id>/<archivo>. Sólo si existe el esquema storage.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('client-files', 'client-files', false, 10485760,
            array['application/pdf','image/png','image/jpeg','image/webp','image/gif','text/plain'])
    on conflict (id) do nothing;
    execute $p$create policy "client-files: insert" on storage.objects for insert to authenticated
      with check (bucket_id = 'client-files' and public.crm_is_group_client(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "client-files: read" on storage.objects for select to authenticated
      using (bucket_id = 'client-files' and (public.crm_role() = 'admin'
        or public.crm_is_group_member(((storage.foldername(name))[1])::uuid)
        or public.crm_is_group_client(((storage.foldername(name))[1])::uuid)))$p$;
  end if;
end $$;
