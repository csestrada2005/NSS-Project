-- B7c (2026-11-28): las visitas se suman EN LA BASE. Antes el servidor traía los renglones de forge_site_visits y sumaba él,
-- pero Supabase entrega como máximo 1,000 renglones por consulta: un sitio con tráfico salía con cifras de menos, sin aviso.
-- Dos funciones de solo lectura, que solo puede llamar el servidor (service_role).

-- Una pestaña Analíticas: por día, por página (50 más vistas), por origen y por aparato, y el primer día con datos.
create or replace function public.forge_visits_summary(p_project uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with r as (
    select day, path, source, device, views, visits from forge_site_visits
    where project_id = p_project and day between p_from and p_to
  )
  select jsonb_build_object(
    'since', (select min(day) from forge_site_visits where project_id = p_project),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'visits', v, 'views', w) order by day)
                      from (select day, sum(visits)::int v, sum(views)::int w from r group by day) d), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'visits', v, 'views', w) order by w desc, path)
                       from (select path, sum(visits)::int v, sum(views)::int w from r group by path order by w desc, path limit 50) d), '[]'::jsonb),
    'sources', coalesce((select jsonb_object_agg(source, v) from (select source, sum(visits)::int v from r group by source) d), '{}'::jsonb),
    'devices', coalesce((select jsonb_object_agg(device, v) from (select device, sum(visits)::int v from r group by device) d), '{}'::jsonb)
  );
$$;

-- Resumen de sitios (admin): por proyecto, el periodo actual [p_mid, p_to] y el anterior [p_from, p_mid).
create or replace function public.forge_sites_overview(p_from date, p_mid date, p_to date)
returns table (project_id uuid, visits int, views int, prev_visits int, prev_views int)
language sql
stable
security definer
set search_path = public
as $$
  select v.project_id,
    coalesce(sum(v.visits) filter (where v.day >= p_mid), 0)::int,
    coalesce(sum(v.views) filter (where v.day >= p_mid), 0)::int,
    coalesce(sum(v.visits) filter (where v.day < p_mid), 0)::int,
    coalesce(sum(v.views) filter (where v.day < p_mid), 0)::int
  from forge_site_visits v
  where v.day between p_from and p_to
  group by v.project_id;
$$;

revoke execute on function public.forge_visits_summary(uuid, date, date) from public, anon, authenticated;
revoke execute on function public.forge_sites_overview(date, date, date) from public, anon, authenticated;
grant execute on function public.forge_visits_summary(uuid, date, date) to service_role;
grant execute on function public.forge_sites_overview(date, date, date) to service_role;
