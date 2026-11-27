-- B7a (2026-11-27): visitas de los sitios importados ('static'). ADITIVA: no toca forge_analytics ni forge_sessions.
-- Base: DB principal de Wyrd.
--   forge_projects.count_visits   interruptor «Contar visitas» (encendido por defecto, decisión A de Samuel). Se aplica al publicar.
--   forge_site_visits             una fila por día (CDMX) + página + origen + dispositivo; views = páginas vistas, visits = visitas nuevas.
--   forge_count_visit(...)        suma +1 en UNA consulta (insert … on conflict), así dos visitas al mismo tiempo no se pisan.
--                                 Solo cuenta proyectos static con el interruptor encendido; devuelve si contó.
-- Sin políticas: RLS encendido y solo el servidor (service_role) lee y escribe. La IP nunca llega aquí.

alter table public.forge_projects add column if not exists count_visits boolean not null default true;

create table if not exists public.forge_site_visits (
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  day date not null,
  path text not null check (char_length(path) between 1 and 200),
  source text not null check (source in ('direct', 'search', 'social', 'other', 'internal')),
  device text not null check (device in ('mobile', 'desktop')),
  views integer not null default 0,
  visits integer not null default 0,
  primary key (project_id, day, path, source, device)
);

alter table public.forge_site_visits enable row level security;

create or replace function public.forge_count_visit(p_project uuid, p_path text, p_source text, p_device text, p_new boolean)
returns boolean
language sql
security definer
set search_path = public
as $$
  with ok as (
    select id from public.forge_projects where id = p_project and kind = 'static' and count_visits
  ), ins as (
    insert into public.forge_site_visits as v (project_id, day, path, source, device, views, visits)
    select ok.id, (now() at time zone 'America/Mexico_City')::date, p_path, p_source, p_device, 1, case when p_new then 1 else 0 end
    from ok
    on conflict (project_id, day, path, source, device)
    do update set views = v.views + 1, visits = v.visits + excluded.visits
    returning 1
  )
  select exists (select 1 from ins);
$$;

revoke all on function public.forge_count_visit(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.forge_count_visit(uuid, text, text, text, boolean) to service_role;
