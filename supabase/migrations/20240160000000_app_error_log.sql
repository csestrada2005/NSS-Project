-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: agrega 1 tabla y 1 función; no cambia datos ni políticas existentes.
--
-- B4, 2026-11-22: registro de errores de la app (Wyrd, CRM, sitios publicados y navegador).
--   · Sólo el SERVIDOR escribe (con la llave de servidor, vía report_app_error). Nadie desde el navegador: la tabla no tiene políticas
--     y se le quitan los permisos a anon/authenticated. El admin de plataforma la LEE a través del servidor (GET /api/admin/errors).
--   · Agrupar: la huella (fingerprint) = ruta + mensaje + hora. El mismo error en la misma hora suma al contador en vez de hacer otro renglón.
--   · Limpieza: cada vez que se inserta, se borran los renglones con más de 30 días (sin tarea programada).
--   · «Atendido»: resolved_at / resolved_by. Si el mismo error vuelve en la misma hora, se reabre.

create table public.app_error_log (
  id uuid primary key default gen_random_uuid(),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  count integer not null default 1 check (count >= 1),
  area text not null check (area in ('wyrd', 'crm', 'sitio', 'navegador')),
  route text check (route is null or char_length(route) <= 200),
  status integer,
  message text not null check (char_length(message) <= 500),
  fingerprint text not null unique check (char_length(fingerprint) <= 64),
  user_id uuid,
  project_id uuid,
  resolved_at timestamptz,
  resolved_by uuid
);
create index app_error_log_last_idx on public.app_error_log (last_at desc);

alter table public.app_error_log enable row level security;
-- Sin políticas, a propósito. Y como Supabase da todos los permisos por defecto, se quitan a mano:
revoke all on public.app_error_log from anon, authenticated;
grant select, insert, update, delete on public.app_error_log to service_role;

create or replace function public.report_app_error(
  p_area text, p_route text, p_status integer, p_message text, p_fingerprint text, p_user uuid, p_project uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.app_error_log where last_at < now() - interval '30 days';
  insert into public.app_error_log (area, route, status, message, fingerprint, user_id, project_id)
  values (p_area, left(p_route, 200), p_status, left(p_message, 500), p_fingerprint, p_user, p_project)
  on conflict (fingerprint) do update
    set count = public.app_error_log.count + 1,
        last_at = now(),
        user_id = coalesce(excluded.user_id, public.app_error_log.user_id),
        resolved_at = null,
        resolved_by = null;
end;
$$;
revoke all on function public.report_app_error(text, text, integer, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.report_app_error(text, text, integer, text, text, uuid, uuid) to service_role;
