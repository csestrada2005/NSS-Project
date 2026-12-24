-- BX1 (2026-12-23, Samuel: B, panel del cliente, ver todo). DB principal de Wyrd.
-- Conexión de un sitio importado con su almacén en BiuBox (3PL). La llave va cifrada (encryptAES256 de server.js, como Google)
-- y nunca sale: el navegador solo ve el nombre de la cuenta, el id de la llave, el vencimiento y los permisos.
-- Aditiva: solo crea la tabla. Sin políticas: solo la lee y la escribe el servidor (service_role).
create table if not exists public.forge_biubox_connections (
  project_id uuid primary key references public.forge_projects(id) on delete cascade,
  key_enc text not null,
  key_id text,
  account_name text,
  expires_at timestamptz,
  permissions text[] not null default '{}',
  connected_by uuid,
  connected_at timestamptz not null default now()
);
alter table public.forge_biubox_connections enable row level security;
revoke all on public.forge_biubox_connections from anon, authenticated;
comment on table public.forge_biubox_connections is 'BX1: llave de BiuBox por sitio (cifrada). Solo el servidor.';
