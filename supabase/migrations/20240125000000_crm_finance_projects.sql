-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: agrega 4 tablas y 3 funciones.
--
-- CRM de Nebu, bloque 7c-F2 (Finanzas: rentabilidad por proyecto), 2026-11-02. Ver CRM.md. Todo en pesos.
--   · «Proyecto» de Finanzas = el grupo de proyecto de un deal ganado.
--   · crm_project_links: liga el proyecto con su proyecto de Wyrd (si el dev ya lo publicó para el cliente, esa liga también vale).
--   · crm_payment_links: a qué proyecto pertenece cada pago (NO se toca la tabla `payments`).
--   · crm_project_costs: gastos extra del proyecto que anota el admin (un dominio, un freelancer...).
--   · crm_finance_settings: tipo de cambio USD->MXN y el % de gasto que prende el aviso.
--   · Los créditos de Forge salen de forge_credit_transactions (solo 'spend' y 'admin_usage'; el uso del admin no se cobra pero sí cuesta).
--   · Funciones solo para admin y finanzas: forge_credit_transactions, payments, deals y forge_projects no se abren a ese rol.

create table public.crm_finance_settings (
  id boolean primary key default true check (id),
  usd_mxn numeric not null default 18 check (usd_mxn > 0),
  alert_pct integer not null default 30 check (alert_pct between 1 and 100),
  updated_at timestamptz not null default now()
);
insert into public.crm_finance_settings (id) values (true);

create table public.crm_project_links (
  group_id uuid primary key references public.crm_groups(id) on delete cascade,
  forge_project_id uuid not null unique,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.crm_payment_links (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index crm_payment_links_group_idx on public.crm_payment_links (group_id);

create table public.crm_project_costs (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  concept text not null check (char_length(concept) between 1 and 200),
  amount numeric not null check (amount > 0),
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index crm_project_costs_group_idx on public.crm_project_costs (group_id);

do $$
declare t text;
begin
  foreach t in array array['crm_finance_settings', 'crm_project_links', 'crm_payment_links', 'crm_project_costs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy %I on public.%I for all using (public.crm_role() in ('admin', 'finanzas')) with check (public.crm_role() in ('admin', 'finanzas'))$p$, t || ': finance all', t);
  end loop;
end $$;

create or replace function public.crm_finance_projects()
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
  return coalesce((
    select jsonb_agg(to_jsonb(r) order by r.closed_at desc nulls last)
    from (
      select g.id as group_id, g.name, d.value as deal_value, coalesce(d.monthly_amount, 0) as monthly_amount, d.closed_at,
             coalesce(pr.full_name, pr.email) as seller,
             fp.fid as forge_project_id,
             coalesce((select sum(p.amount) from public.payments p join public.crm_payment_links l on l.payment_id = p.id
                       where l.group_id = g.id and p.status = 'paid'), 0) as collected,
             coalesce((select sum(t.cost_usd) from public.forge_credit_transactions t
                       where t.project_id = fp.fid and t.type in ('spend', 'admin_usage')), 0) as credits_usd,
             coalesce((select sum(abs(t.amount_credits)) from public.forge_credit_transactions t
                       where t.project_id = fp.fid and t.type = 'spend'), 0) as credits_units,
             coalesce((select sum(c.amount) from public.crm_project_costs c where c.group_id = g.id), 0) as extras
      from public.crm_groups g
      join public.deals d on d.id = g.deal_id
      left join public.profiles pr on pr.id = d.user_id
      left join lateral (select coalesce(l.forge_project_id, v.forge_project_id) as fid
                         from (select 1) x
                         left join public.crm_project_links l on l.group_id = g.id
                         left join public.crm_client_previews v on v.group_id = g.id) fp on true
      where g.kind = 'project'
    ) r), '[]'::jsonb);
end;
$$;

create or replace function public.crm_finance_unlinked_payments()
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
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'description', description, 'invoice_number', invoice_number, 'created_at', created_at) order by created_at desc)
    from (select p.* from public.payments p
          where p.status = 'paid' and not exists (select 1 from public.crm_payment_links l where l.payment_id = p.id)
          order by p.created_at desc limit 100) u), '[]'::jsonb);
end;
$$;

create or replace function public.crm_finance_forge_projects()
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
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by created_at desc)
    from (select id, name, created_at from public.forge_projects order by created_at desc limit 300) f), '[]'::jsonb);
end;
$$;

revoke all on function public.crm_finance_projects(), public.crm_finance_unlinked_payments(), public.crm_finance_forge_projects() from public, anon;
grant execute on function public.crm_finance_projects(), public.crm_finance_unlinked_payments(), public.crm_finance_forge_projects() to authenticated, service_role;
