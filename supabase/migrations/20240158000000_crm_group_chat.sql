-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. ADITIVA: no borra ni cambia filas, columnas ni reglas existentes.
-- CRM C6 (2026-11-21): chat de grupos con archivos, búsqueda y menciones.
--   · 3 columnas nuevas (opcionales) en crm_group_messages para el adjunto: ruta, nombre y tipo.
--   · Bucket PRIVADO nuevo «group-chat-files» (10 MB; mismos tipos que client-files). NO se usa «client-files» porque ahí leen los
--     clientes del grupo y el chat es sólo del equipo. Ruta: <group_id>/<archivo>. Sólo miembros del grupo y admin suben y leen.
--   · crm_group_search: busca en el servidor dentro de UN grupo (con las reglas de lectura de quien pregunta).
--   · crm_group_send: envía un mensaje (con adjunto y/o menciones) y avisa a los mencionados que SON miembros del grupo.

alter table public.crm_group_messages
  add column if not exists file_path text,
  add column if not exists file_name text,
  add column if not exists file_type text;

alter table public.crm_group_messages add constraint crm_group_messages_file_ck
  check (file_path is null or (kind = 'user' and file_name is not null and file_path like group_id::text || '/%'));

-- Bucket privado + reglas (mismo patrón con CASE de la 20240128: no convierte a uuid rutas de otros buckets).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('group-chat-files', 'group-chat-files', false, 10485760,
            array['application/pdf','image/png','image/jpeg','image/webp','image/gif','text/plain'])
    on conflict (id) do nothing;
    execute $p$create policy "group-chat-files: insert" on storage.objects for insert to authenticated
      with check (case when bucket_id = 'group-chat-files' then (public.crm_role() = 'admin'
        or public.crm_is_group_member(((storage.foldername(name))[1])::uuid)) else false end)$p$;
    execute $p$create policy "group-chat-files: read" on storage.objects for select to authenticated
      using (case when bucket_id = 'group-chat-files' then (public.crm_role() = 'admin'
        or public.crm_is_group_member(((storage.foldername(name))[1])::uuid)) else false end)$p$;
  end if;
end $$;

-- Búsqueda: security invoker = las reglas de lectura de crm_group_messages mandan (miembro o admin). Escapa % _ \ del texto buscado.
create or replace function public.crm_group_search(p_group uuid, p_q text, p_limit int default 30)
returns table (id uuid, author_id uuid, body text, created_at timestamptz)
language sql
stable
security invoker
set search_path = public
as $$
  select m.id, m.author_id, m.body, m.created_at
  from public.crm_group_messages m
  where m.group_id = p_group and m.deleted_at is null and length(trim(p_q)) >= 2
    and m.body ilike '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by m.created_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 50)
$$;
revoke all on function public.crm_group_search(uuid, text, int) from public;
grant execute on function public.crm_group_search(uuid, text, int) to authenticated;

-- Envío con adjunto/menciones. Sólo miembros del grupo o admin. Sólo se avisa a MIEMBROS del grupo, y nunca a quien escribe.
create or replace function public.crm_group_send(p_group uuid, p_body text, p_mentions uuid[] default '{}', p_file_path text default null, p_file_name text default null, p_file_type text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid(); mid uuid; gname text;
begin
  if me is null or not (public.crm_role() = 'admin' or public.crm_is_group_member(p_group)) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  insert into public.crm_group_messages (group_id, author_id, kind, body, file_path, file_name, file_type)
  values (p_group, me, 'user', p_body, p_file_path, p_file_name, p_file_type)
  returning id into mid;
  select name into gname from public.crm_groups where id = p_group;
  insert into public.notifications (user_id, type, title, body, payload, read)
  select gm.profile_id, 'group_mention', 'Te mencionaron en ' || coalesce(gname, 'un grupo'), left(p_body, 140),
         jsonb_build_object('group_id', p_group, 'message_id', mid), false
  from public.crm_group_members gm
  where gm.group_id = p_group and gm.profile_id = any (coalesce(p_mentions, '{}')) and gm.profile_id <> me;
  return mid;
end;
$$;
revoke all on function public.crm_group_send(uuid, text, uuid[], text, text, text) from public;
grant execute on function public.crm_group_send(uuid, text, uuid[], text, text, text) to authenticated;
