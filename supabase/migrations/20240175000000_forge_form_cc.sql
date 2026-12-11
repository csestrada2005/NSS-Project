-- CM2 (2026-12-12, Samuel: A). DB principal de Wyrd.
-- Hasta 2 correos más a los que llegan los mensajes del formulario del sitio, además de `email`.
-- Solo la escribe el servidor (service_role); el servidor ya los valida (formInbox.cleanCc). Aditiva: no toca filas existentes.
alter table public.forge_form_destinations add column if not exists cc text[] not null default '{}';
alter table public.forge_form_destinations drop constraint if exists forge_form_destinations_cc_check;
alter table public.forge_form_destinations add constraint forge_form_destinations_cc_check
  check (cardinality(cc) <= 2 and array_to_string(cc, ' ') !~ '[<>"]');
