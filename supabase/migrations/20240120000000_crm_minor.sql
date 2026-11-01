-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra filas ni columnas; no cambia políticas.
-- Agrega un disparador en `crm_tasks` (sólo INSERTA en `notifications`) y reemplaza la función crm_join_general (20240119).
--
-- CRM de Nebu, pendientes menores, 2026-11-02:
--   · Aviso a quien recibe una tarea que mandó otra persona (o a quien se la reasignan).
--   · Quien se queda sin rol o pasa a cliente sale del grupo «General» (la 20240119 sólo sabía meter).

create or replace function public.crm_notify_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.assigned_to is distinct from new.created_by
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    insert into public.notifications (user_id, type, title, body, payload, read)
    values (new.assigned_to, 'task_assigned', 'Nueva tarea', new.title, jsonb_build_object('task_id', new.id), false);
  end if;
  return null;
end;
$$;
drop trigger if exists crm_notify_task_assigned on public.crm_tasks;
create trigger crm_notify_task_assigned after insert or update of assigned_to on public.crm_tasks
  for each row execute function public.crm_notify_task_assigned();

create or replace function public.crm_join_general()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare gid uuid;
begin
  select id into gid from public.crm_groups where kind = 'team' and name = 'General';
  if gid is null then return null; end if;
  if new.role is null or new.role = 'cliente' then
    delete from public.crm_group_members where group_id = gid and profile_id = new.id;
  else
    insert into public.crm_group_members (group_id, profile_id) values (gid, new.id) on conflict do nothing;
  end if;
  return null;
end;
$$;
