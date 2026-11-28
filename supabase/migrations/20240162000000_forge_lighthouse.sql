-- B7b-2 (2026-11-28): auditoría Lighthouse en segundo plano. Una fila por proyecto y tipo (celular / computadora):
-- el último intento (status, error_code, started_at) y las últimas calificaciones buenas (measured_at). Un intento que falla
-- deja las calificaciones anteriores. Solo la usa el servidor (service_role): RLS encendido y sin reglas.
create table if not exists public.forge_lighthouse (
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  strategy text not null check (strategy in ('mobile', 'desktop')),
  status text not null check (status in ('running', 'done', 'failed')),
  error_code text,
  url text,
  started_at timestamptz not null default now(),
  perf_score int,
  a11y_score int,
  best_practices_score int,
  seo_score int,
  lcp_ms int,
  tbt_ms int,
  cls numeric,
  ttfb_ms int,
  measured_at timestamptz,
  primary key (project_id, strategy)
);

alter table public.forge_lighthouse enable row level security;
revoke all on public.forge_lighthouse from anon, authenticated;
