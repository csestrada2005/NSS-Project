-- CORREOS-BG (2026-12-12, Samuel: A). DB principal de Wyrd.
-- Color de fondo del correo al cliente (pago, acuse, cita); como el color de los enlaces, es del sitio y se copia a sus otras plantillas.
-- Aditiva: las filas existentes quedan en blanco (igual que hoy). Solo la escribe el servidor (service_role).
alter table public.forge_site_mail_templates add column if not exists bg text not null default '#ffffff';
alter table public.forge_site_mail_templates drop constraint if exists forge_site_mail_templates_bg_check;
alter table public.forge_site_mail_templates add constraint forge_site_mail_templates_bg_check check (bg ~ '^#[0-9a-f]{6}$');
