-- PI1 (2026-12-08, Samuel: A). DB principal de Wyrd.
-- Lo que la IA decidió NO arreglar de «Lo que Google marcó» (rendimiento/accesibilidad/buenas prácticas):
-- [{ id, title, items, reason, by, at }]. Deja de ir al chat y al botón «Arreglar lo auditado»; vuelve si Google
-- nombra algo nuevo en ese punto. Solo la escribe el servidor (service_role); igual que security_ignored.
alter table public.forge_projects add column if not exists perf_ignored jsonb not null default '[]'::jsonb;
