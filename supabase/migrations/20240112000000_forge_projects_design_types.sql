-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: añade una columna
-- opcional; no borra ni cambia datos, políticas ni permisos existentes.
--
-- Por qué (2026-10-12, "Tipo de negocio decidido UNA vez"): el tipo de negocio
-- (fila de la base de diseño) lo elegía la IA en cada sesión del navegador, una
-- vez desde el pedido y otra desde el DESIGN.md, y podía salir distinto. Ahora se
-- decide una vez y se guarda aquí: {"product": "<product_type>", "ui": "<ui_category>"}
-- con los nombres EXACTOS de la base (DesignContextService). NULL = sin decidir.
--
-- RLS: la política "owner" de forge_projects (ALL, dueño) cubre la fila entera,
-- columna nueva incluida.

alter table public.forge_projects
  add column if not exists design_types jsonb;
