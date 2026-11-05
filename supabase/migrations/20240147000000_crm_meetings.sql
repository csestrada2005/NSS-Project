-- Conectores, bloque 2: solicitar junta. Una fila por petición. Sólo el servidor (service_role) lee y escribe: RLS prendido y sin políticas
-- (el servidor decide quién ve qué: cada quien lo suyo, el admin todo). 'confirming' = un admin la está confirmando ahora mismo (evita dos eventos).
create table if not exists crm_meetings (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references profiles(id) on delete cascade,
  topic text not null check (char_length(topic) between 3 and 200),
  proposed_at timestamptz not null,
  duration_min int not null default 30 check (duration_min in (15, 30, 45, 60)),
  status text not null default 'pending' check (status in ('pending', 'confirming', 'confirmed', 'cancelled')),
  confirmed_by uuid references profiles(id) on delete set null,
  meet_url text,
  calendar_event_id text,
  mail_sent boolean not null default false,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index if not exists crm_meetings_requested_by_idx on crm_meetings (requested_by, created_at desc);
alter table crm_meetings enable row level security;
