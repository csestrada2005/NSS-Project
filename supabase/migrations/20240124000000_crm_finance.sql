-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: agrega una tabla y una función.
--
-- CRM de Nebu, bloque 7c-F1 (Finanzas: el dinero del mes), 2026-11-02. Ver CRM.md. Todo en pesos.
--   · crm_costs: costos fijos (se anotan una vez y se repiten cada mes hasta que se «terminan») y variables (un solo mes).
--     «origen» deja la puerta abierta a cargos de la tarjeta de la empresa (hoy siempre 'manual').
--   · crm_finance_overview(): lo que Finanzas lee de `payments` y `deals`, que NO se abren al rol finanzas (cada quien ve lo suyo):
--     cobrado por mes, por cobrar (pendiente/vencido) y mensualidades (ingreso recurrente). Sólo admin y finanzas.

create table public.crm_costs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('fijo', 'variable')),
  name text not null check (char_length(name) between 1 and 200),
  amount numeric not null check (amount > 0),
  start_month date not null check (extract(day from start_month) = 1),
  end_month date check (end_month is null or (extract(day from end_month) = 1 and end_month >= start_month)),
  source text not null default 'manual' check (source in ('manual', 'tarjeta')),
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (kind = 'fijo' or end_month is null)
);
create index crm_costs_start_idx on public.crm_costs (start_month);
alter table public.crm_costs enable row level security;
create policy "crm_costs: finance all" on public.crm_costs for all
  using (public.crm_role() in ('admin', 'finanzas')) with check (public.crm_role() in ('admin', 'finanzas'));

create or replace function public.crm_finance_overview(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.crm_role(), '') not in ('admin', 'finanzas') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'income_by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', m, 'paid', s) order by m)
      from (select date_trunc('month', created_at)::date as m, sum(amount) as s
            from public.payments
            where status = 'paid' and created_at >= p_from and created_at < (p_to + interval '1 month')
            group by 1) x), '[]'::jsonb),
    'pending_total', coalesce((select sum(amount) from public.payments where status = 'pending'), 0),
    'overdue_total', coalesce((select sum(amount) from public.payments where status = 'overdue'), 0),
    'receivables', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'status', status, 'due_date', due_date,
                                          'description', description, 'invoice_number', invoice_number))
      from (select * from public.payments where status in ('pending', 'overdue')
            order by due_date nulls last, created_at limit 50) r), '[]'::jsonb),
    'mrr', coalesce((select sum(monthly_amount) from public.deals where stage = 'closed_won'), 0)
  );
end;
$$;
revoke all on function public.crm_finance_overview(date, date) from public, anon;
grant execute on function public.crm_finance_overview(date, date) to authenticated, service_role;
