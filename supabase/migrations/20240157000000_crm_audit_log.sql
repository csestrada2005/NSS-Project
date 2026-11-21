-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: agrega 1 tabla, 4 funciones y 5 disparadores; no cambia datos ni políticas existentes.
--
-- CRM, historial de cambios (C4), 2026-11-21: quién movió qué (lead reasignado, monto cambiado, rol otorgado...).
--   · crm_audit_log es SÓLO INSERTAR: nadie puede editar ni borrar un renglón (ni admin, ni la app, ni la llave de servidor). Un
--     disparador lo impide; para limpiar datos de prueba hay que desactivarlo a mano con SQL. Sin llaves foráneas: el registro sobrevive
--     aunque se borre el lead, el deal o la persona.
--   · Quién escribe: los disparadores de abajo (monto y mensualidad de deals, cobros, pagos al equipo: así cuentan también los cambios
--     que hace la app desde el navegador y el webhook de Stripe) y el SERVIDOR (reasignar, roles). Nadie puede insertar desde el navegador.
--   · Quién lee (por funciones; la tabla no tiene políticas): el admin todo; cada persona sólo el historial de SUS leads y deals
--     (el dueño actual). El historial del deal junta este registro con deal_stage_history.

create table public.crm_audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid,                                              -- NULL = el sistema (Stripe, servidor sin sesión)
  action text not null check (char_length(action) between 1 and 60),
  subject_type text not null check (subject_type in ('lead', 'deal', 'charge', 'payout', 'person')),
  subject_id uuid not null,
  lead_id uuid,                                               -- para el historial del lead
  deal_id uuid,                                               -- para el historial del deal (también cobros de ese deal)
  old_value jsonb,
  new_value jsonb,
  reason text check (char_length(reason) <= 300)
);
create index crm_audit_log_lead_idx on public.crm_audit_log (lead_id, created_at desc) where lead_id is not null;
create index crm_audit_log_deal_idx on public.crm_audit_log (deal_id, created_at desc) where deal_id is not null;
create index crm_audit_log_actor_idx on public.crm_audit_log (actor_id, created_at desc);
create index crm_audit_log_created_idx on public.crm_audit_log (created_at desc);

alter table public.crm_audit_log enable row level security;
-- Sin políticas, a propósito. Y como Supabase da todos los permisos por defecto, se quitan a mano:
revoke all on public.crm_audit_log from anon, authenticated;
grant select, insert on public.crm_audit_log to service_role;

create or replace function public.crm_audit_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'crm_audit_log is append-only' using errcode = '42501';
end;
$$;
create trigger crm_audit_no_change before update or delete on public.crm_audit_log
  for each row execute function public.crm_audit_immutable();
create trigger crm_audit_no_truncate before truncate on public.crm_audit_log
  for each statement execute function public.crm_audit_immutable();

-- Escritura desde los disparadores. Sin permiso para nadie más: si el navegador pudiera llamarla, podría falsificar renglones.
create or replace function public.crm_audit_add(p_action text, p_type text, p_id uuid, p_lead uuid, p_deal uuid, p_old jsonb, p_new jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.crm_audit_log (actor_id, action, subject_type, subject_id, lead_id, deal_id, old_value, new_value)
  values (auth.uid(), p_action, p_type, p_id, p_lead, p_deal, p_old, p_new);
$$;
revoke all on function public.crm_audit_add(text, text, uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;

-- 1. Deals: monto y mensualidad.
create or replace function public.crm_audit_deals()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.value is distinct from old.value then
    perform public.crm_audit_add('deal_value_changed', 'deal', new.id, null, new.id, jsonb_build_object('value', old.value), jsonb_build_object('value', new.value));
  end if;
  if new.monthly_amount is distinct from old.monthly_amount then
    perform public.crm_audit_add('deal_monthly_changed', 'deal', new.id, null, new.id, jsonb_build_object('monthly_amount', old.monthly_amount), jsonb_build_object('monthly_amount', new.monthly_amount));
  end if;
  return null;
end;
$$;
create trigger crm_audit_deals after update of value, monthly_amount on public.deals
  for each row execute function public.crm_audit_deals();

-- 2. Cobros (crm_charges): crear, cambiar (monto, fecha, concepto), pagarse y cancelarse (borrarse).
create or replace function public.crm_audit_charges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  snap jsonb;
  prev jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.crm_audit_add('charge_created', 'charge', new.id, null, new.deal_id,
      null, jsonb_build_object('amount', new.amount, 'kind', new.kind, 'concept', new.concept, 'status', new.status, 'due_date', new.due_date, 'period', new.period));
  elsif tg_op = 'DELETE' then
    perform public.crm_audit_add('charge_cancelled', 'charge', old.id, null, old.deal_id,
      jsonb_build_object('amount', old.amount, 'kind', old.kind, 'concept', old.concept, 'status', old.status, 'due_date', old.due_date, 'period', old.period), null);
  else
    snap := jsonb_build_object('amount', new.amount, 'concept', new.concept, 'status', new.status, 'due_date', new.due_date);
    prev := jsonb_build_object('amount', old.amount, 'concept', old.concept, 'status', old.status, 'due_date', old.due_date);
    if snap is distinct from prev then
      perform public.crm_audit_add(case when new.status = 'paid' and old.status <> 'paid' then 'charge_paid' else 'charge_changed' end,
        'charge', new.id, null, new.deal_id, prev, snap);
    end if;
  end if;
  return null;
end;
$$;
create trigger crm_audit_charges after insert or delete or update of amount, concept, status, due_date on public.crm_charges
  for each row execute function public.crm_audit_charges();

-- 3. Pagos al equipo (crm_team_payouts): crear, cambiar monto o estado, borrar.
create or replace function public.crm_audit_payouts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.crm_audit_add('payout_created', 'payout', new.id, null, null,
      null, jsonb_build_object('person_id', new.person_id, 'amount', new.amount, 'concept', new.concept, 'status', new.status));
  elsif tg_op = 'DELETE' then
    perform public.crm_audit_add('payout_deleted', 'payout', old.id, null, null,
      jsonb_build_object('person_id', old.person_id, 'amount', old.amount, 'concept', old.concept, 'status', old.status), null);
  elsif new.status is distinct from old.status or new.amount is distinct from old.amount then
    perform public.crm_audit_add(case when new.status is distinct from old.status then 'payout_status_changed' else 'payout_changed' end, 'payout', new.id, null, null,
      jsonb_build_object('person_id', old.person_id, 'amount', old.amount, 'status', old.status), jsonb_build_object('person_id', new.person_id, 'amount', new.amount, 'status', new.status));
  end if;
  return null;
end;
$$;
create trigger crm_audit_payouts after insert or delete or update of status, amount on public.crm_team_payouts
  for each row execute function public.crm_audit_payouts();

-- 4. Leer. Historial de UN lead o deal: el admin siempre; el vendedor sólo si es el dueño actual. El del deal incluye las etapas.
create or replace function public.crm_audit_for(p_type text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_type not in ('lead', 'deal') then raise exception 'BAD_TYPE' using errcode = '22023'; end if;
  if coalesce(public.crm_role(), '') <> 'admin' then
    if p_type = 'lead' and not exists (select 1 from public.contacts where id = p_id and owner_id = auth.uid()) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    if p_type = 'deal' and not exists (select 1 from public.deals where id = p_id and user_id = auth.uid()) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'at', e.at, 'actor_id', e.actor_id, 'actor_name', coalesce(p.full_name, p.email), 'action', e.action,
      'old_value', e.old_value, 'new_value', e.new_value, 'reason', e.reason) order by e.at desc)
    from (
      select a.id, a.created_at as at, a.actor_id, a.action, a.old_value, a.new_value, a.reason
        from public.crm_audit_log a
       where (p_type = 'lead' and a.lead_id = p_id) or (p_type = 'deal' and a.deal_id = p_id)
      union all
      select h.id, h.created_at, h.changed_by, 'stage_changed', jsonb_build_object('stage', h.from_stage), jsonb_build_object('stage', h.to_stage), null
        from public.deal_stage_history h
       where p_type = 'deal' and h.deal_id = p_id
    ) e left join public.profiles p on p.id = e.actor_id
  ), '[]'::jsonb);
end;
$$;
grant execute on function public.crm_audit_for(text, uuid) to authenticated, service_role;

-- 5. Vista general (sólo admin): filtro por persona (quien lo hizo, o a quien le tocó) y por fechas (día de Ciudad de México).
create or replace function public.crm_audit_list(p_person uuid default null, p_from date default null, p_to date default null, p_limit int default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.crm_role(), '') <> 'admin' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.at desc) from (
      select a.created_at as at, jsonb_build_object('id', a.id, 'at', a.created_at, 'actor_id', a.actor_id, 'actor_name', coalesce(ap.full_name, ap.email),
        'action', a.action, 'subject_type', a.subject_type, 'subject_id', a.subject_id,
        'subject_label', case a.subject_type when 'lead' then (select name from public.contacts where id = a.subject_id)
                                              when 'deal' then (select title from public.deals where id = a.subject_id)
                                              when 'person' then (select coalesce(full_name, email) from public.profiles where id = a.subject_id) end,
        'old_value', a.old_value, 'new_value', a.new_value, 'reason', a.reason) as j
        from public.crm_audit_log a left join public.profiles ap on ap.id = a.actor_id
       where (p_person is null or a.actor_id = p_person or (a.subject_type = 'person' and a.subject_id = p_person)
              or a.old_value ->> 'owner_id' = p_person::text or a.new_value ->> 'owner_id' = p_person::text or a.new_value ->> 'person_id' = p_person::text)
         and (p_from is null or (a.created_at at time zone 'America/Mexico_City')::date >= p_from)
         and (p_to is null or (a.created_at at time zone 'America/Mexico_City')::date <= p_to)
       order by a.created_at desc
       limit least(greatest(coalesce(p_limit, 200), 1), 500)
    ) x
  ), '[]'::jsonb);
end;
$$;
grant execute on function public.crm_audit_list(uuid, date, date, int) to authenticated, service_role;
