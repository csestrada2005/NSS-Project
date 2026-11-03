-- DB: principal de Wyrd (NO la de ningún fixture). No cambia nada existente: agrega 1 función de sólo lectura.
--
-- CRM «Crear en Forge», bloque 1 (2026-11-03): el brief del deal para el dev, SIN dinero.
--   · Un dev no puede leer `deals` (RLS), y no debe ver valor ni mensualidad. Esta función le da sólo lo que le toca:
--     compañía (o nombre del contacto, o título del deal), alcance, plazos y fecha límite.
--   · Sólo admin, o un miembro del grupo con rol dev/vendedor. El cliente no la usa.

create or replace function public.crm_group_brief(gid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'company', coalesce(nullif(btrim(c.company), ''), nullif(btrim(c.name), ''), d.title),
    'scope', d.scope_description,
    'timeline', d.timeline,
    'deadline', d.deadline,
    'forge_project_id', coalesce(l.forge_project_id, v.forge_project_id)  -- null = «Por iniciar»; con valor = «En Forge»
  )
  from public.crm_groups g
  join public.deals d on d.id = g.deal_id
  left join public.contacts c on c.id = d.contact_id
  left join public.crm_project_links l on l.group_id = g.id
  left join public.crm_client_previews v on v.group_id = g.id
  where g.id = gid and g.kind = 'project'
    and (public.crm_role() = 'admin' or (public.crm_role() in ('dev', 'vendedor') and public.crm_is_group_member(gid)))
$$;

revoke all on function public.crm_group_brief(uuid) from public;
grant execute on function public.crm_group_brief(uuid) to authenticated, service_role;
