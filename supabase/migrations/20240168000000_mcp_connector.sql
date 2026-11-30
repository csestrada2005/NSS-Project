-- WN6 M0 (2026-11-30): conector MCP de Wyrd para Claude. Aditiva: tablas nuevas, nada existente cambia.
-- Las escribe y lee SOLO el servidor (llave de servicio): RLS encendido y sin políticas = nadie más entra.
-- Fichas y códigos se guardan como huella sha256, nunca en claro. La sesión de base de la persona va cifrada.

create table if not exists public.mcp_oauth_clients (
  client_id text primary key,
  info jsonb not null,                       -- lo que Claude registró (DCR): nombre, redirect_uris…
  created_at timestamptz not null default now()
);

create table if not exists public.mcp_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  scopes text[] not null,
  db_session_enc text,                       -- sesión de Supabase de la persona (cifrada), para que la base aplique sus reglas
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists mcp_connections_user_idx on public.mcp_connections(user_id);

-- Pedido de «Conectar con Claude»: nace en /authorize, la persona lo aprueba en la app y se canjea una vez en /token.
create table if not exists public.mcp_auth_requests (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  scopes text[] not null default '{}',
  state text,
  resource text,
  code_hash text unique,
  user_id uuid references auth.users(id) on delete cascade,
  connection_id uuid references public.mcp_connections(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists public.mcp_tokens (
  token_hash text primary key,
  connection_id uuid not null references public.mcp_connections(id) on delete cascade,
  kind text not null check (kind in ('access', 'refresh')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists mcp_tokens_connection_idx on public.mcp_tokens(connection_id);

-- Un renglón por llamada a herramienta. args_summary = solo nombres y tamaños de argumentos, sin contenido.
create table if not exists public.mcp_audit_log (
  id bigserial primary key,
  user_id uuid,
  connection_id uuid,
  tool text not null,
  ok boolean not null,
  args_summary jsonb not null default '{}',
  error text,
  created_at timestamptz not null default now()
);
create index if not exists mcp_audit_log_user_idx on public.mcp_audit_log(user_id, created_at desc);

alter table public.mcp_oauth_clients enable row level security;
alter table public.mcp_connections enable row level security;
alter table public.mcp_auth_requests enable row level security;
alter table public.mcp_tokens enable row level security;
alter table public.mcp_audit_log enable row level security;
