-- DB: principal de Wyrd (NO la de ningún fixture). ADITIVA: una tabla nueva; no toca datos, políticas ni permisos existentes.
-- Requiere la migración 20240150 (forge_projects.kind).
--
-- Por qué (2026-11-10, A2a): la vista previa de un sitio importado se sirve en <token>.<PREVIEW_HOST>. El token NO es el id del proyecto:
-- se puede revocar y regenerar, y cada dirección es una fila con su destino (hoy: el sitio vivo; mañana, una copia congelada para el
-- cliente con kind = 'client' y version_id, sin cambiar el servidor de previews).
--   token       26 caracteres base32 en minúsculas (130 bits), generados por el servidor.
--   kind        'preview' (la del estudio) o 'client' (reservado para la versión congelada; hoy sin uso).
--   version_id  vacío = el sitio vivo. Reservado.
--   revoked_at  una dirección revocada responde 404 y deja crear otra.
-- RLS: encendido y SIN políticas: sólo el servidor (service_role) lee y escribe. Nadie con sesión ve los tokens.
-- Quitarlo: drop table public.forge_site_hosts;

create table if not exists public.forge_site_hosts (
  token text primary key check (token ~ '^[a-z2-7]{26}$'),
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  kind text not null default 'preview' check (kind in ('preview', 'client')),
  version_id uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- Una sola dirección de estudio viva por proyecto (las de cliente pueden ser varias).
create unique index if not exists forge_site_hosts_one_live_preview
  on public.forge_site_hosts (project_id) where kind = 'preview' and revoked_at is null;

alter table public.forge_site_hosts enable row level security;
