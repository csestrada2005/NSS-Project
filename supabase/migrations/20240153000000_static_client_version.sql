-- DB: principal de Wyrd (NO la de ningún fixture). ADITIVA: una columna nueva, un índice nuevo y un check relajado; no toca datos ni políticas.
-- Requiere 20240122 (crm_client_previews) y 20240151 (forge_site_hosts).
--
-- Por qué (CL-1, 2026-11-13): «Publicar para el cliente» con un sitio importado guarda una copia congelada de sus archivos y le da una
-- dirección propia (forge_site_hosts kind='client'). La fila de crm_client_previews ya no lleva el HTML (html = ''), lleva el token.
--   - Una sola copia viva por proyecto: al publicar otra vez se revoca la anterior.
--   - html puede ser '' SOLO cuando site_token trae valor; sin token sigue exigiéndose 1..8 000 000 caracteres como hasta hoy.
-- Quitarlo: alter table crm_client_previews drop constraint crm_client_previews_html_check;
--           alter table crm_client_previews add constraint crm_client_previews_html_check check (char_length(html) between 1 and 8000000);
--           alter table crm_client_previews drop column site_token; drop index forge_site_hosts_one_live_client;

alter table public.crm_client_previews add column if not exists site_token text;

alter table public.crm_client_previews drop constraint if exists crm_client_previews_html_check;
alter table public.crm_client_previews add constraint crm_client_previews_html_check
  check (char_length(html) <= 8000000 and (site_token is not null or char_length(html) >= 1));

create unique index if not exists forge_site_hosts_one_live_client
  on public.forge_site_hosts (project_id) where kind = 'client' and revoked_at is null;
