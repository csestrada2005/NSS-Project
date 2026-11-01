-- Y6 (2026-11-01): crear archivos en tanda hacia cola en UNA fila (forge_projects.file_count) y el rol
-- authenticated corta a los 8 s (57014): package.json se perdia al crear un proyecto.
-- Nadie lee file_count. Se borra SOLO el trigger; la funcion sync_forge_file_count se queda.
-- DB: principal de Wyrd. Para revertir: ver el comentario del final.

DROP TRIGGER IF EXISTS forge_files_count_sync ON public.forge_files;

-- Revertir (no ejecutar salvo que haga falta):
-- CREATE TRIGGER forge_files_count_sync AFTER INSERT OR DELETE ON public.forge_files
--   FOR EACH ROW EXECUTE FUNCTION sync_forge_file_count();
