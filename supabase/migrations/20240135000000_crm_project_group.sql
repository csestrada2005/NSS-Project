-- DB: principal de Wyrd (NO la de ningún fixture). No cambia nada existente: agrega 1 función de sólo lectura.
--
-- CRM «Crear en Forge», bloque 4 (2026-11-03): «Publicar para el cliente» deja de preguntar el grupo cuando el proyecto ya nació ligado.
--   · Devuelve el grupo al que pertenece un proyecto de Wyrd: la liga de «Crear en Forge» / Finanzas (crm_project_links) o, si no hay,
--     la de una publicación anterior (crm_client_previews). null = proyecto suelto (sólo el admin los tiene).
--   · Un dev no puede leer crm_project_links (sólo admin y finanzas), por eso esta función. Sólo responde a admin o a un miembro
--     del grupo; a cualquier otro le devuelve null.

create or replace function public.crm_project_group(p_project uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select g.id
  from (
    select group_id, 1 as pri from public.crm_project_links where forge_project_id = p_project
    union all
    select group_id, 2 from public.crm_client_previews where forge_project_id = p_project
  ) x
  join public.crm_groups g on g.id = x.group_id
  where public.crm_role() = 'admin' or public.crm_is_group_member(g.id)
  order by x.pri
  limit 1
$$;

revoke all on function public.crm_project_group(uuid) from public;
grant execute on function public.crm_project_group(uuid) to authenticated;
