-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva salvo UNA función que se reemplaza (crm_team_payout_delete: ahora rechaza lo ya pagado).
-- Agrega 4 funciones y 1 disparador.
--
-- CRM «corregir errores», bloque 4 (dinero), 2026-11-05. Regla de Samuel: lo ya pagado NO se edita ni se borra.
--   · Cobro (mensualidad o pago único): admin/finanzas lo editan (monto, concepto, fecha) o lo cancelan mientras esté PENDIENTE y
--     sin comprobante en revisión (con comprobante primero se confirma o se rechaza). Se corrige también el renglón de `payments`.
--   · Pago al equipo: se edita (monto y concepto) mientras no esté pagado; uno pagado ya no se borra.
--   · Horas/sesiones/juntas del plan: se editan (mismas personas que pueden borrarlas).
--   · Un pago ya pagado (`payments`) no se borra ni cambia de monto desde el navegador (el servidor con llave de servicio sí puede).

-- 1. Cobros ---------------------------------------------------------------------------------------------------------------
create or replace function public.crm_charge_update(p_charge uuid, p_amount numeric, p_concept text, p_due date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare c record; label text := left(btrim(p_concept), 200);
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 or label = '' then raise exception 'BAD_INPUT' using errcode = '22023'; end if;
  select id, payment_id, status into c from public.crm_charges where id = p_charge;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  if c.status <> 'pending' then raise exception 'ALREADY_PAID' using errcode = '22023'; end if;
  if exists (select 1 from public.crm_transfer_proofs where charge_id = p_charge and status = 'en_revision') then raise exception 'HAS_PROOF' using errcode = '22023'; end if;
  update public.crm_charges set amount = p_amount, concept = label, due_date = p_due where id = p_charge;
  update public.payments set amount = p_amount, description = label, due_date = p_due where id = c.payment_id;
end;
$$;

create or replace function public.crm_charge_cancel(p_charge uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare c record; cl uuid;
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select id, payment_id, group_id, concept, status into c from public.crm_charges where id = p_charge;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  if c.status <> 'pending' then raise exception 'ALREADY_PAID' using errcode = '22023'; end if;
  if exists (select 1 from public.crm_transfer_proofs where charge_id = p_charge and status = 'en_revision') then raise exception 'HAS_PROOF' using errcode = '22023'; end if;
  select d.client_profile_id into cl from public.crm_groups g join public.deals d on d.id = g.deal_id where g.id = c.group_id;
  delete from public.payments where id = c.payment_id;        -- se lleva el cobro, su liga al proyecto y sus comprobantes rechazados
  if cl is not null then
    insert into public.notifications (user_id, type, title, body, payload, read)
    values (cl, 'charge_canceled', 'Un cobro se canceló', c.concept, jsonb_build_object('group_id', c.group_id), false);
  end if;
end;
$$;

-- 2. Pagos al equipo ------------------------------------------------------------------------------------------------------
create or replace function public.crm_team_payout_update(p_id uuid, p_amount numeric, p_concept text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare s text; label text := left(btrim(p_concept), 200);
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 or label = '' then raise exception 'BAD_INPUT' using errcode = '22023'; end if;
  select status into s from public.crm_team_payouts where id = p_id;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  if s = 'pagado' then raise exception 'ALREADY_PAID' using errcode = '22023'; end if;
  update public.crm_team_payouts set amount = p_amount, concept = label where id = p_id;
end;
$$;

-- Reemplaza la anterior: un pago ya pagado no se borra.
create or replace function public.crm_team_payout_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare s text;
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select status into s from public.crm_team_payouts where id = p_id;
  if s = 'pagado' then raise exception 'ALREADY_PAID' using errcode = '22023'; end if;
  delete from public.crm_team_payouts where id = p_id;
end;
$$;

-- 3. Horas, sesiones y juntas del plan -------------------------------------------------------------------------------------
create or replace function public.crm_plan_update_entry(p_id uuid, p_on_date date, p_hours numeric, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare e record; v_access text;
begin
  select * into e from public.crm_plan_entries where id = p_id;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  v_access := public.crm_plan_access(e.group_id);
  if not (v_access = 'admin' or (v_access = 'dev' and e.component = 'mejoras' and e.created_by = auth.uid())) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.crm_plan_entries
     set on_date = coalesce(p_on_date, on_date),
         hours = case when e.component = 'mejoras' then p_hours else null end,
         note = nullif(btrim(p_note), '')
   where id = p_id;
end;
$$;

revoke all on function public.crm_charge_update(uuid, numeric, text, date), public.crm_charge_cancel(uuid), public.crm_team_payout_update(uuid, numeric, text),
  public.crm_plan_update_entry(uuid, date, numeric, text) from public;
grant execute on function public.crm_charge_update(uuid, numeric, text, date), public.crm_charge_cancel(uuid), public.crm_team_payout_update(uuid, numeric, text),
  public.crm_plan_update_entry(uuid, date, numeric, text) to authenticated;

-- 4. Un pago pagado ya no se borra ni cambia de monto desde el navegador -----------------------------------------------------
create or replace function public.payments_paid_lock()
returns trigger
language plpgsql
set search_path = public
as $$
declare jwt_role text := auth.jwt() ->> 'role';
begin
  if jwt_role is null or jwt_role = 'service_role' then
    return case tg_op when 'DELETE' then old else new end;
  end if;
  if old.status = 'paid' and (tg_op = 'DELETE' or new.amount is distinct from old.amount) then
    raise exception 'PAID_LOCKED' using errcode = '22023';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;
drop trigger if exists payments_paid_lock on public.payments;
create trigger payments_paid_lock before delete or update of amount on public.payments
  for each row execute function public.payments_paid_lock();
