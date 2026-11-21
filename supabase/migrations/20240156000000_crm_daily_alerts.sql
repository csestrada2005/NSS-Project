-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: agrega 1 columna y 1 tabla; no cambia nada existente.
--
-- CRM, alertas diarias (C3), 2026-11-21.
--   · profiles.crm_daily_email: si la persona quiere el correo diario del CRM (por defecto sí). Cada quien la cambia en su fila,
--     igual que email_alerts; no da ningún permiso.
--   · crm_alert_log: registro de lo ya avisado hoy (día + persona + clave de la alerta), para no repetir la misma alerta el mismo día ni
--     mandar dos correos. Sólo la escribe y lee el servidor (llave de servidor): RLS activa y sin políticas, a propósito.
--     Claves especiales: '_email' (ya se mandó su correo) y '_run' con el usuario nulo 000…0 (ya corrió la tarea de hoy).

alter table public.profiles add column if not exists crm_daily_email boolean not null default true;

create table public.crm_alert_log (
  day date not null,
  user_id uuid not null,
  key text not null check (char_length(key) between 1 and 250),
  created_at timestamptz not null default now(),
  primary key (day, user_id, key)
);

alter table public.crm_alert_log enable row level security;
