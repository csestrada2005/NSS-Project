-- WN4 (2026-11-30): WhatsApp del negocio por proyecto (formato +<dígitos>). El sitio arma enlaces wa.me con mensaje pre-escrito.
-- Aditiva: columna nueva vacía; nada cambia para los proyectos que no lo usen. La escribe solo el servidor.
alter table public.forge_projects add column if not exists whatsapp text;
