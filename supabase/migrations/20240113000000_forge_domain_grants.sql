-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: crea una tabla nueva; no borra ni cambia datos, políticas ni
-- permisos existentes.
--
-- Por qué (2026-10-25, F1 de dominios): la cuenta de Cloudflare de Nebu tiene los dominios de TODOS sus clientes. Un proyecto
-- sólo puede conectar un dominio (o un subdominio suyo) que esté asignado a ÉL en esta tabla (server/domainGrants.js).
--  - source 'assigned': lo asignó Samuel con scripts/domainAssign.mjs (dominios que ya estaban en la cuenta);
--  - source 'external': el dueño trajo un dominio de otro proveedor y Wyrd lo agregó como zona nueva.
-- Un dominio pertenece a UN solo proyecto (llave primaria = el dominio).
--
-- RLS encendido y SIN políticas: sólo el servidor (service_role) la lee y escribe; nadie desde el navegador.

create table if not exists public.forge_domain_grants (
  domain text primary key check (domain = lower(domain)),
  project_id uuid not null references public.forge_projects (id) on delete cascade,
  zone_id text,
  source text not null default 'assigned' check (source in ('assigned', 'external')),
  granted_at timestamptz not null default now()
);

create index if not exists forge_domain_grants_project_idx on public.forge_domain_grants (project_id);

alter table public.forge_domain_grants enable row level security;
