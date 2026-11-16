-- DB: principal de Wyrd (NO la de ningún fixture). ADITIVA: dos columnas con valor por defecto en forge_site_ai; no toca datos, políticas ni permisos.
-- APLICAR ANTES de desplegar IA-3: el servidor ya lee estas columnas y, sin ellas, las funciones de IA dejarían de responder.
--
-- Por qué (IA-3, 2026-11-17): una función de IA puede declarar quién puede llamarla y qué tablas de la base del sitio lee.
--   requires  'anyone' (por defecto: como hasta ahora) | 'user' | 'admin'
--   data      hasta 3 fuentes [{ table, columns, limit, order_by, by_id }]; la forma la valida el servidor.
-- Las funciones que ya existen quedan 'anyone' y sin datos: se comportan igual.
-- Quitarlo: alter table public.forge_site_ai drop column data, drop column requires;

alter table public.forge_site_ai add column if not exists requires text not null default 'anyone' check (requires in ('anyone', 'user', 'admin'));
alter table public.forge_site_ai add column if not exists data jsonb not null default '[]'::jsonb check (jsonb_typeof(data) = 'array' and jsonb_array_length(data) <= 3);
