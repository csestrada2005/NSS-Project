-- GRUPOS SIN CLIENTES (2026-12-12, Samuel). DB principal de Wyrd (NO la de ningún fixture). Una transacción.
-- Los clientes no forman parte de ningún grupo del equipo (los mencionaban y les llegaba el aviso a su panel).
--   · Candado: un cliente (profiles.role = 'cliente') que se intente meter en crm_group_members se ignora sin error
--     (sin error para no tumbar el disparador de «deal ganado» ni otro flujo que agregue gente en lote).
--   · Al pasar a cliente, sale de TODOS los grupos (antes sólo de «General").
--   · BORRA FILAS: las membresías de clientes que ya existan (no toca grupos, mensajes ni perfiles).

create or replace function public.crm_group_members_no_clients()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.profiles where id = new.profile_id and role = 'cliente') then return null; end if;
  return new;
end;
$$;
drop trigger if exists crm_group_members_no_clients on public.crm_group_members;
create trigger crm_group_members_no_clients before insert on public.crm_group_members
  for each row execute function public.crm_group_members_no_clients();

create or replace function public.crm_join_general()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare gid uuid;
begin
  if new.role = 'cliente' then
    delete from public.crm_group_members where profile_id = new.id;
    return null;
  end if;
  select id into gid from public.crm_groups where kind = 'team' and name = 'General';
  if gid is null then return null; end if;
  if new.role is null then
    delete from public.crm_group_members where group_id = gid and profile_id = new.id;
  else
    insert into public.crm_group_members (group_id, profile_id) values (gid, new.id) on conflict do nothing;
  end if;
  return null;
end;
$$;

delete from public.crm_group_members gm using public.profiles p where p.id = gm.profile_id and p.role = 'cliente';
