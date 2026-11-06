-- DB: principal de Wyrd (NO la de ningún fixture). Agrega 1 tabla; no cambia nada existente.
--
-- Conectores, bloque 4: las hojas y la carpeta que Wyrd crea en el Google del dueño del sitio, una sola vez por proyecto.
--   · Sólo el servidor la usa (RLS prendida y sin políticas): el navegador no la lee ni la escribe.
--   · Se borra con el proyecto.

create table if not exists public.forge_site_google (
  project_id uuid primary key references public.forge_projects(id) on delete cascade,
  forms_sheet_id text,
  bookings_sheet_id text,
  folder_id text,
  created_at timestamptz not null default now()
);
alter table public.forge_site_google enable row level security;
