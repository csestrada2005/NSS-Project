-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. Confirmado por Samuel con la frase tecleada (2026-11-03).
--
-- CRM «Crear en Forge», bloque 3: un desarrollador YA NO crea proyectos sueltos de Wyrd; nacen de la tarjeta del cliente.
--   · NO borra ni cambia la regla existente "owner" de forge_projects. AGREGA una regla restrictiva (se suma con Y a las demás)
--     que rechaza el INSERT directo cuando quien llama tiene rol `dev`. Quitarla = `drop policy` de esa sola regla.
--   · Los demás roles (admin, vendedor, usuarios de Wyrd sin rol del CRM) siguen exactamente igual.
--   · crm_create_forge_project (security definer, dueño de la tabla) sigue pudiendo insertar: es el ÚNICO camino del dev.
--   · Cuota: un dev recibe 15 USD de crédito en ese proyecto al crearlo (15 USD x 300 = 4500 unidades internas; la pantalla
--     divide entre 100). El admin no recibe cuota: no se cobra del saldo del proyecto.

create policy "forge_projects: dev no inserta suelto" on public.forge_projects
  as restrictive for insert
  with check (coalesce(public.crm_role(), '') <> 'dev');

create or replace function public.crm_create_forge_project(gid uuid, p_name text, p_prompt text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
  v_quota constant integer := 4500;   -- 15 USD
begin
  if auth.uid() is null or not (public.crm_role() = 'admin' or (public.crm_role() = 'dev' and public.crm_is_group_member(gid))) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from public.crm_groups where id = gid and kind = 'project') then
    raise exception 'NOT_A_PROJECT_GROUP' using errcode = '22023';
  end if;
  if v_name = '' or char_length(v_name) > 120 then
    raise exception 'BAD_NAME' using errcode = '22023';
  end if;
  if exists (select 1 from public.crm_project_links where group_id = gid)
     or exists (select 1 from public.crm_client_previews where group_id = gid) then
    raise exception 'ALREADY_LINKED' using errcode = '23505';
  end if;

  insert into public.forge_projects (user_id, name, initial_prompt)
  values (auth.uid(), v_name, btrim(coalesce(p_prompt, '')))
  returning id into v_id;
  insert into public.crm_project_links (group_id, forge_project_id) values (gid, v_id);

  if public.crm_role() = 'dev' then
    insert into public.crm_project_credits (project_id, developer_id, granted, balance) values (v_id, auth.uid(), v_quota, v_quota);
    insert into public.crm_credit_grants (project_id, developer_id, delta, granted_by) values (v_id, auth.uid(), v_quota, null);
  end if;
  return v_id;
end;
$$;

revoke all on function public.crm_create_forge_project(uuid, text, text) from public;
grant execute on function public.crm_create_forge_project(uuid, text, text) to authenticated;
