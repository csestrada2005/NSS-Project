-- B9c (2026-11-29): Google Search Console por proyecto importado (dirección, código de la etiqueta META, estado, sitemap enviado).
-- Aditiva: columna nueva vacía; nada cambia para los proyectos que no lo usen. La escribe solo el servidor.
alter table public.forge_projects add column if not exists search_console jsonb;
