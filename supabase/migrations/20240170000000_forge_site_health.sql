-- WN9 (2026-12-01): última revisión de cada sitio importado publicado (vigilante diario, server/siteHealth.js).
-- Aditiva: tabla nueva, nada existente cambia. La escribe y lee SOLO el servidor (llave de servicio): RLS encendido y sin políticas.
create table if not exists public.forge_site_health (
  project_id uuid primary key references public.forge_projects(id) on delete cascade,
  status text not null check (status in ('ok', 'fail')),
  checks jsonb not null default '[]'::jsonb,   -- [{ id, label, ok, detail }]
  checked_at timestamptz not null default now(),
  changed_at timestamptz not null default now()  -- cuándo pasó a su estado actual
);
alter table public.forge_site_health enable row level security;
