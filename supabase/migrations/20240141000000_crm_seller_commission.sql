-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: 1 columna, 1 índice, 1 función y 1 disparador. No borra ni cambia datos existentes.
--
-- Comisión del vendedor, automática (2026-11-05, decisión de Samuel): cada vez que un pago de un deal pasa a «paid», el vendedor dueño
-- del deal recibe una fila «por pagar» en «Pagos al equipo» por el 10% de ESE pago (el monto de `payments.amount`, sin IVA).
--   · Sólo si el dueño del deal es un `vendedor` (un deal del admin no genera comisión).
--   · Una sola vez por pago: `payment_id` es único (si el pago se marca pagado otra vez, no se duplica).
--   · No toca pagos que ya estaban pagados antes de esta migración (el disparador sólo ve el cambio a «paid»).
--   · Si el pago se regresa a pendiente, la fila de comisión se queda: el admin la borra a mano en Pagos al equipo.

alter table public.crm_team_payouts add column if not exists payment_id uuid references public.payments(id) on delete set null;
create unique index if not exists crm_team_payouts_payment_uidx on public.crm_team_payouts (payment_id) where payment_id is not null;

create or replace function public.crm_seller_commission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare seller uuid; pay numeric;
begin
  if new.status <> 'paid' or new.deal_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'paid' then return new; end if;
  select d.user_id into seller from public.deals d join public.profiles p on p.id = d.user_id where d.id = new.deal_id and p.role = 'vendedor';
  if seller is null then return new; end if;
  pay := round(new.amount * 0.10, 2);
  if pay <= 0 then return new; end if;
  insert into public.crm_team_payouts (person_id, amount, concept, status, payment_id)
  values (seller, pay, left('Comisión 10% — ' || coalesce(nullif(btrim(new.description), ''), 'pago de cliente'), 200), 'por_pagar', new.id)
  on conflict (payment_id) where payment_id is not null do nothing;
  return new;
end;
$$;

drop trigger if exists crm_seller_commission_trg on public.payments;
create trigger crm_seller_commission_trg after insert or update of status on public.payments
  for each row execute function public.crm_seller_commission();
