-- BX2 (2026-12-23, Samuel: B = refresco + notificación al cliente). DB principal de Wyrd.
-- Avisos (webhooks) de BiuBox: el secreto del webhook va cifrado junto a la llave; cada aviso se guarda UNA vez (BiuBox repite).
-- Aditiva: columnas nuevas vacías y una tabla nueva. Sin políticas: solo el servidor (service_role). El servidor borra los de +90 días.
alter table public.forge_biubox_connections add column if not exists webhook_secret_enc text;
alter table public.forge_biubox_connections add column if not exists last_event_at timestamptz;
alter table public.forge_biubox_connections add column if not exists last_event_type text;

create table if not exists public.forge_biubox_events (
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  event_id text not null,
  type text not null,
  number text,
  change text,
  occurred_at timestamptz,
  received_at timestamptz not null default now(),
  primary key (project_id, event_id)
);
create index if not exists forge_biubox_events_recent_idx on public.forge_biubox_events (project_id, received_at desc);
alter table public.forge_biubox_events enable row level security;
revoke all on public.forge_biubox_events from anon, authenticated;
comment on table public.forge_biubox_events is 'BX2: avisos de BiuBox recibidos (uno por id). Solo el servidor.';
