-- WNN2 (2026-11-30): plantillas de los correos al comprador de un sitio importado (pedido pagado, acuse de formulario,
-- cita confirmada). Una fila por proyecto y evento; asunto y cuerpo en texto plano (Wyrd dibuja el marco y el pie fijo).
-- `enabled` solo importa para form_ack (el acuse sale únicamente si el dueño lo enciende). Aditiva.
-- Sólo el servidor (service_role) lee y escribe: RLS prendido y sin políticas.
create table if not exists forge_site_mail_templates (
  project_id uuid not null references forge_projects(id) on delete cascade,
  event text not null check (event in ('order_paid', 'form_ack', 'booking_confirmed')),
  subject text not null check (char_length(subject) between 1 and 120),
  body text not null check (char_length(body) between 1 and 2000),
  band text not null default '#111111' check (band ~ '^#[0-9a-f]{6}$'),
  logo text not null default '' check (char_length(logo) <= 300),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (project_id, event)
);
alter table forge_site_mail_templates enable row level security;
