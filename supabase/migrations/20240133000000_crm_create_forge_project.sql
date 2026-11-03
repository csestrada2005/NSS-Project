-- DB: principal de Wyrd (NO la de ningún fixture). No cambia nada existente: agrega 1 función.
--
-- CRM «Crear en Forge», bloque 2 (2026-11-03): el proyecto de Wyrd nace DESDE la tarjeta del cliente, ya ligado.
--   · Un solo paso atómico: crea el forge_projects (dueño = quien llama) y la liga con el grupo (crm_project_links).
--   · Quién: el admin, o un dev que es miembro de ese grupo de proyecto.
--   · Un grupo se crea UNA vez: si ya tiene liga (de Finanzas o de «Publicar para el cliente»), falla con ALREADY_LINKED.
--   · El bloque 3 cierra la puerta vieja (insertar suelto) y agrega aquí la cuota de créditos.

create or replace function public.crm_create_forge_project(gid uuid, p_name text, p_prompt text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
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
  return v_id;
end;
$$;

revoke all on function public.crm_create_forge_project(uuid, text, text) from public;
grant execute on function public.crm_create_forge_project(uuid, text, text) to authenticated;
