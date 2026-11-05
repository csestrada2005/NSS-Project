-- Conectores, bloque 1: la conexión de Google de cada persona (hoy sólo admins). Una fila por persona.
-- El permiso (refresh token) va CIFRADO por el servidor. Sólo el servidor (service_role) lee y escribe: RLS prendido y sin políticas.
create table if not exists google_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  refresh_token_enc text not null,
  scopes text not null,
  status text not null default 'connected' check (status in ('connected', 'revoked')),
  connected_at timestamptz not null default now()
);
alter table google_connections enable row level security;
