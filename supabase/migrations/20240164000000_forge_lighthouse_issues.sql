-- B9b (2026-11-29): además de las calificaciones, lo que Google marcó en la última medición buena (lista corta, sin SEO).
-- Aditiva: columna nueva vacía; las filas de antes quedan igual hasta que se vuelva a medir.
alter table public.forge_lighthouse add column if not exists issues jsonb;
