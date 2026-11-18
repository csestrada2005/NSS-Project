-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. Aditiva: no borra filas ni columnas.
--
-- CRM, Bloque 2 de «menos restrictivo» (2026-11-18):
--   1. «Otros servicios» en el deal: un renglón libre. other_services = texto; other_quoted = lo que se cotizó al cliente
--      (solo informativo); other_monthly = lo que se queda Nebu al mes (informativo; NO entra a la mensualidad ni a la comisión:
--      si hay un pago real, se crea como cobro en Finanzas). Los deals de hoy quedan con las tres en NULL.
--   2. crm_plan_ensure: si el proyecto NO tiene propuesta, las piezas del plan nacen APAGADAS (antes: todas prendidas).
--      Con propuesta no cambia nada. Los planes ya creados no se tocan (on conflict do nothing). Revertir = volver a poner `true`.

alter table public.deals
  add column if not exists other_services text check (other_services is null or char_length(other_services) <= 500),
  add column if not exists other_quoted numeric check (other_quoted is null or other_quoted >= 0),
  add column if not exists other_monthly numeric check (other_monthly is null or other_monthly >= 0);

create or replace function public.crm_plan_ensure(gid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.crm_groups where id = gid and kind = 'project') then return; end if;
  insert into public.crm_plans (group_id, start_date)
  select gid, coalesce(d.closed_at::date, current_date)
  from public.crm_groups g left join public.deals d on d.id = g.deal_id where g.id = gid
  on conflict do nothing;
  insert into public.crm_plan_items (group_id, component, included)
  select gid, k, coalesce((p.components ->> k)::boolean, false)
  from unnest(array['web', 'sistema', 'anuncios', 'mejoras', 'capacitacion']) as k
  left join (select pr.components from public.crm_proposals pr join public.crm_groups g on g.deal_id = pr.deal_id where g.id = gid) p on true
  on conflict do nothing;
end;
$$;
