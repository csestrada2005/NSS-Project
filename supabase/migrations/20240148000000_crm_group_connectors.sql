-- Conectores, bloque 3: el desarrollador (o el admin) decide, por proyecto, si el cliente puede conectar su Google. Una fila por grupo de proyecto.
-- Sólo el servidor (service_role) lee y escribe: RLS prendido y sin políticas. Sin fila = apagado.
create table if not exists crm_group_connectors (
  group_id uuid primary key references crm_groups(id) on delete cascade,
  google_enabled boolean not null default false,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table crm_group_connectors enable row level security;
