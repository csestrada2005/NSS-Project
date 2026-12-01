-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: 1 columna, 1 política nueva y el guardia de edición reescrito (misma firma).
-- No borra datos ni políticas.
--
-- WN6 M4 (2026-12-01): estado de cada cambio pedido por un cliente: nuevo → en_curso → hecho. Lo cambia el EQUIPO del proyecto
-- (admin o miembro del grupo que no sea cliente), desde el CRM o desde el conector de Claude. El cliente lo ve, no lo cambia.
-- El guardia de antes marcaba «editado» en CUALQUIER cambio; ahora:
--   · el texto solo lo cambia su autor (y solo eso marca edited_at);
--   · el estado solo lo cambia el equipo;
--   · grupo, autor y fecha de creación nunca se mueven.
-- La llave de servicio (sin auth.uid()) puede cambiar ambos, como antes.

alter table public.crm_change_requests
  add column if not exists status text not null default 'nuevo' check (status in ('nuevo', 'en_curso', 'hecho'));

-- ¿Es del equipo de ese proyecto? (admin, o miembro del grupo que no sea cliente).
create or replace function public.crm_is_project_team(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.crm_role(), '') = 'admin'
      or (coalesce(public.crm_role(), 'cliente') <> 'cliente' and public.crm_is_group_member(gid))
$$;
revoke all on function public.crm_is_project_team(uuid) from public;
grant execute on function public.crm_is_project_team(uuid) to authenticated, service_role;

create policy "crm_change_requests: team status" on public.crm_change_requests for update
  using (public.crm_is_project_team(group_id))
  with check (public.crm_is_project_team(group_id));

create or replace function public.crm_change_request_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  new.group_id := old.group_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if new.body is distinct from old.body then
    if me is not null and me is distinct from old.author_id then
      new.body := old.body;                 -- el equipo no reescribe lo que pidió el cliente
      new.edited_at := old.edited_at;
    else
      new.edited_at := now();
    end if;
  else
    new.edited_at := old.edited_at;         -- cambiar solo el estado no es «editar»
  end if;
  if new.status is distinct from old.status and me is not null and not public.crm_is_project_team(old.group_id) then
    new.status := old.status;               -- el cliente no marca sus propios cambios como hechos
  end if;
  return new;
end;
$$;
