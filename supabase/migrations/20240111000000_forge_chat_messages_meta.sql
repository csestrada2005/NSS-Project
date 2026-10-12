-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: añade una columna
-- opcional; no borra ni cambia datos, políticas ni permisos existentes.
--
-- Por qué (2026-10-12, "Plan más claro" bloque 1): de cada respuesta de la IA
-- sólo se guardaba el texto, así que al recargar se perdían los pasos, el aviso
-- de seguridad, el "aún no se puede publicar" y las tarjetas de cancelado/error.
-- `meta` guarda esos detalles de la tarjeta (ver ChatPersistenceService). La IA
-- no la lee: el contexto del pipeline sigue usando sólo `content`.
--
-- RLS: la política owner_forge_chat (ALL, dueño del proyecto) cubre la fila
-- entera, columna nueva incluida.

alter table public.forge_chat_messages
  add column if not exists meta jsonb;
