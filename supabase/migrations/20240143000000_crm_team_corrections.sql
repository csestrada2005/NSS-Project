-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: 2 columnas, 2 políticas, 3 disparadores y 1 función. No cambia ni borra ninguna política existente.
--
-- CRM «corregir errores», bloque 3 (equipo), 2026-11-05:
--   · Avances (updates) del proyecto: quien lo escribió (o el admin) lo edita o lo borra. El cliente y el equipo ven el cambio.
--     El aviso que el avance dejó en el chat del grupo se corrige solo (se reescribe, o queda como «mensaje eliminado»).
--   · Mensajes del chat: cada quien borra los suyos (el admin cualquiera). NO se editan. El mensaje queda como «eliminado»
--     (sin su texto), no desaparece, para que la conversación no quede con huecos.

-- 1. Avances --------------------------------------------------------------------------------------------------------------
alter table public.crm_project_updates add column if not exists edited_at timestamptz;

create policy "crm_project_updates: author edit" on public.crm_project_updates for update
  using (author_id = auth.uid() or public.crm_role() = 'admin')
  with check (author_id = auth.uid() or public.crm_role() = 'admin');
create policy "crm_project_updates: author delete" on public.crm_project_updates for delete
  using (author_id = auth.uid() or public.crm_role() = 'admin');

-- Al editar sólo cambia el texto.
create or replace function public.crm_project_update_guard()
returns trigger
language plpgsql
as $$
begin
  new.group_id := old.group_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  new.edited_at := now();
  return new;
end;
$$;
drop trigger if exists crm_project_update_guard on public.crm_project_updates;
create trigger crm_project_update_guard before update on public.crm_project_updates
  for each row execute function public.crm_project_update_guard();

-- 2. Mensajes del chat: «eliminado» ---------------------------------------------------------------------------------------
alter table public.crm_group_messages add column if not exists deleted_at timestamptz;

create or replace function public.crm_message_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare m record;
begin
  select id, group_id, author_id, kind into m from public.crm_group_messages where id = p_id;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  if m.kind <> 'user' then raise exception 'NOT_DELETABLE' using errcode = '22023'; end if;
  if not (public.crm_role() = 'admin' or (m.author_id = auth.uid() and public.crm_is_group_member(m.group_id))) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.crm_group_messages set body = '—', deleted_at = now() where id = p_id;
end;
$$;
revoke all on function public.crm_message_delete(uuid) from public;
grant execute on function public.crm_message_delete(uuid) to authenticated;

-- 3. El aviso que dejó el avance en el chat se mantiene al día -------------------------------------------------------------
create or replace function public.crm_update_notice_id(p_group uuid, p_text text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.crm_group_messages
  where group_id = p_group and kind = 'system' and deleted_at is null and body = p_text
  order by created_at desc limit 1;
$$;

create or replace function public.crm_update_notice_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare who text; mid uuid;
begin
  select coalesce(nullif(full_name, ''), email, 'Desarrollador') into who from public.profiles where id = old.author_id;
  mid := public.crm_update_notice_id(old.group_id, 'Update de ' || who || ': ' || old.body);
  if mid is null then return null; end if;
  if tg_op = 'DELETE' then
    update public.crm_group_messages set body = '—', deleted_at = now() where id = mid;
  else
    update public.crm_group_messages set body = 'Update de ' || who || ': ' || new.body where id = mid;
  end if;
  return null;
end;
$$;
drop trigger if exists crm_update_notice_edit on public.crm_project_updates;
create trigger crm_update_notice_edit after update of body on public.crm_project_updates
  for each row when (old.body is distinct from new.body) execute function public.crm_update_notice_sync();
drop trigger if exists crm_update_notice_del on public.crm_project_updates;
create trigger crm_update_notice_del after delete on public.crm_project_updates
  for each row execute function public.crm_update_notice_sync();
