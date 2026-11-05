-- Bloque 3: a dónde llega el formulario de un sitio (destino «correo»). Una fila por proyecto.
-- Sólo el servidor (service_role) lee y escribe: RLS prendido y sin políticas.
create table if not exists forge_form_destinations (
  project_id uuid primary key references forge_projects(id) on delete cascade,
  email text not null check (email ~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+\.[^[:space:]@<>"]+$'),
  updated_at timestamptz not null default now()
);
alter table forge_form_destinations enable row level security;
