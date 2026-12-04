-- CF1 (2026-12-05): dónde vive el sitio publicado de cada proyecto. null = Vercel (lo de siempre); 'cloudflare' = servidor de sitios
-- (server/sitesCf.js). Aditiva: columna nueva sin valor por defecto, ninguna fila existente cambia. La escribe solo el servidor.
alter table public.forge_projects add column if not exists site_host text;
alter table public.forge_projects drop constraint if exists forge_projects_site_host_check;
alter table public.forge_projects add constraint forge_projects_site_host_check check (site_host is null or site_host in ('vercel', 'cloudflare'));
