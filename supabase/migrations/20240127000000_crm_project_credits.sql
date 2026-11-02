-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: agrega 3 tablas y 5 funciones.
-- NO toca forge_credit_wallets, deduct_credits ni las carteras de nadie. Sólo ESCRIBE (vía deduct_project_credits) en
-- forge_credit_transactions, con el mismo formato que ya usa deduct_credits ('deduction').
--
-- CRM de Nebu, Créditos por proyecto — paso 1 (base de datos), 2026-11-02. Ver CRM.md.
--   · Un desarrollador (rol `dev`) gasta SÓLO los créditos que el admin le otorgó para ESE proyecto de Wyrd.
--   · crm_project_credits: saldo por (proyecto, desarrollador). `granted` = total otorgado; `balance` = lo que queda;
--     usado = granted - balance. Unidades internas (la pantalla divide entre 100, igual que las carteras).
--   · Sólo funciones escriben: el admin otorga (crm_grant_project_credits), el servidor descuenta (deduct_project_credits,
--     sólo service_role) y el desarrollador pide más (crm_request_project_credits). Nadie edita el saldo a mano.
--   · deduct_project_credits copia la regla de deduct_credits: cobra completo si alcanza; si no alcanza pero queda algo, drena
--     a cero y registra el costo real completo; con saldo cero o sin fila, no cobra. La fila queda bloqueada (FOR UPDATE).

create table public.crm_project_credits (
  project_id uuid not null,
  developer_id uuid not null references auth.users(id) on delete cascade,
  granted integer not null default 0 check (granted >= 0),
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now(),
  primary key (project_id, developer_id),
  check (balance <= granted)
);
create index crm_project_credits_dev_idx on public.crm_project_credits (developer_id);

create table public.crm_credit_grants (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  developer_id uuid not null references auth.users(id) on delete cascade,
  delta integer not null check (delta <> 0),
  granted_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.crm_credit_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  developer_id uuid not null references auth.users(id) on delete cascade,
  note text check (char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending', 'done')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index crm_credit_requests_one_pending on public.crm_credit_requests (project_id, developer_id) where status = 'pending';

alter table public.crm_project_credits enable row level security;
alter table public.crm_credit_grants enable row level security;
alter table public.crm_credit_requests enable row level security;
create policy "crm_project_credits: read" on public.crm_project_credits for select
  using (public.crm_role() = 'admin' or developer_id = auth.uid());
create policy "crm_credit_grants: admin read" on public.crm_credit_grants for select
  using (public.crm_role() = 'admin');
create policy "crm_credit_requests: read" on public.crm_credit_requests for select
  using (public.crm_role() = 'admin' or developer_id = auth.uid());
-- Sin políticas de escritura: sólo las funciones de abajo (security definer) escriben.

-- 1. El admin otorga (delta > 0) o quita (delta < 0; nunca baja de cero) créditos de un proyecto a un desarrollador.
create or replace function public.crm_grant_project_credits(p_project uuid, p_dev uuid, p_delta integer)
returns table (granted integer, balance integer)
language plpgsql
security definer
set search_path = public
as $$
declare v_bal integer; v_applied integer; v_name text; v_granted integer;
begin
  if coalesce(public.crm_role(), '') <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_delta is null or p_delta = 0 then
    raise exception 'delta must be non-zero';
  end if;
  if not exists (select 1 from public.profiles where id = p_dev and role = 'dev') then
    raise exception 'target must be a developer';
  end if;

  insert into public.crm_project_credits (project_id, developer_id) values (p_project, p_dev) on conflict do nothing;
  select c.balance into v_bal from public.crm_project_credits c where c.project_id = p_project and c.developer_id = p_dev for update;

  v_applied := case when p_delta > 0 then p_delta else -least(-p_delta, v_bal) end;
  if v_applied = 0 then
    return query select c.granted, c.balance from public.crm_project_credits c where c.project_id = p_project and c.developer_id = p_dev;
    return;
  end if;

  update public.crm_project_credits c
     set granted = c.granted + v_applied, balance = c.balance + v_applied, updated_at = now()
   where c.project_id = p_project and c.developer_id = p_dev
   returning c.granted, c.balance into v_granted, v_bal;

  insert into public.crm_credit_grants (project_id, developer_id, delta, granted_by) values (p_project, p_dev, v_applied, auth.uid());

  if v_applied > 0 then
    update public.crm_credit_requests set status = 'done', resolved_at = now()
     where project_id = p_project and developer_id = p_dev and status = 'pending';
    select name into v_name from public.forge_projects where id = p_project;
    insert into public.notifications (user_id, type, title, body, payload, read)
    values (p_dev, 'credits_granted', 'Créditos otorgados',
            coalesce(v_name, 'Proyecto') || ': +' || trim(to_char(v_applied / 100.0, 'FM999,990.0')) || ' créditos',
            jsonb_build_object('project_id', p_project), false);
  end if;
  return query select v_granted, v_bal;
end;
$$;

-- 2. El desarrollador pide más créditos para un proyecto (una sola petición pendiente a la vez) y se avisa a los admins.
create or replace function public.crm_request_project_credits(p_project uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_name text; v_who text; v_new uuid;
begin
  if coalesce(public.crm_role(), '') <> 'dev' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.crm_credit_requests (project_id, developer_id, note)
  values (p_project, auth.uid(), nullif(trim(p_note), '')) on conflict do nothing returning id into v_new;
  if v_new is null then return; end if;      -- ya había una pendiente: no se avisa dos veces

  select name into v_name from public.forge_projects where id = p_project;
  select coalesce(nullif(full_name, ''), email, 'Un desarrollador') into v_who from public.profiles where id = auth.uid();
  insert into public.notifications (user_id, type, title, body, payload, read)
  select a.id, 'credits_request', 'Piden créditos', v_who || ' pide créditos para ' || coalesce(v_name, 'un proyecto'),
         jsonb_build_object('project_id', p_project, 'developer_id', auth.uid()), false
  from public.profiles a where a.role = 'admin';
end;
$$;

-- 3. El SERVIDOR descuenta el costo de una acción del saldo del proyecto (sólo service_role). `charged` = lo que de verdad se cobró.
create or replace function public.deduct_project_credits(
  p_user_id uuid, p_project_id uuid, p_amount integer,
  p_intent_type text default null, p_tokens_input integer default 0, p_tokens_output integer default 0, p_cost_usd numeric default null
)
returns table (success boolean, new_balance integer, partial boolean, charged integer)
language plpgsql
security definer
set search_path = public
as $$
declare v_bal integer; v_take integer;
begin
  if p_amount is null or p_amount < 0 then
    raise exception 'deduct_project_credits: p_amount must be a non-negative integer, got %', p_amount;
  end if;
  if p_user_id is null or p_project_id is null then
    return query select false, 0, false, 0; return;
  end if;
  select c.balance into v_bal from public.crm_project_credits c where c.project_id = p_project_id and c.developer_id = p_user_id for update;
  if not found then
    return query select false, 0, false, 0; return;
  end if;
  if p_amount = 0 then
    return query select true, v_bal, false, 0; return;
  end if;
  v_take := least(v_bal, p_amount);
  if v_take <= 0 then
    return query select false, v_bal, false, 0; return;
  end if;
  update public.crm_project_credits c set balance = c.balance - v_take, updated_at = now()
   where c.project_id = p_project_id and c.developer_id = p_user_id;
  insert into public.forge_credit_transactions (user_id, project_id, type, description, amount_credits, tokens_input, tokens_output, cost_usd)
  values (p_user_id, p_project_id, 'deduction', p_intent_type, -v_take, p_tokens_input, p_tokens_output, p_cost_usd);
  return query select true, v_bal - v_take, v_take < p_amount, v_take;
end;
$$;

-- 4. Lo que la pestaña «Créditos» del admin lee de una vez.
create or replace function public.crm_credits_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.crm_role(), '') <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('project_id', c.project_id, 'project_name', coalesce(f.name, '(proyecto borrado)'),
               'developer_id', c.developer_id, 'developer_name', coalesce(nullif(p.full_name, ''), p.email),
               'granted', c.granted, 'balance', c.balance, 'used', c.granted - c.balance)
               order by f.name nulls last, p.full_name)
      from public.crm_project_credits c
      left join public.forge_projects f on f.id = c.project_id
      left join public.profiles p on p.id = c.developer_id), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'project_id', r.project_id, 'project_name', coalesce(f.name, '(proyecto borrado)'),
               'developer_id', r.developer_id, 'developer_name', coalesce(nullif(p.full_name, ''), p.email), 'note', r.note, 'created_at', r.created_at)
               order by r.created_at)
      from public.crm_credit_requests r
      left join public.forge_projects f on f.id = r.project_id
      left join public.profiles p on p.id = r.developer_id
      where r.status = 'pending'), '[]'::jsonb),
    'developers', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', coalesce(nullif(full_name, ''), email)) order by full_name)
      from public.profiles where role = 'dev'), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by created_at desc)
      from (select id, name, created_at from public.forge_projects order by created_at desc limit 300) f), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.crm_grant_project_credits(uuid, uuid, integer), public.crm_request_project_credits(uuid, text),
  public.deduct_project_credits(uuid, uuid, integer, text, integer, integer, numeric), public.crm_credits_overview() from public, anon;
revoke all on function public.deduct_project_credits(uuid, uuid, integer, text, integer, integer, numeric) from authenticated;
grant execute on function public.crm_grant_project_credits(uuid, uuid, integer), public.crm_request_project_credits(uuid, text), public.crm_credits_overview() to authenticated, service_role;
grant execute on function public.deduct_project_credits(uuid, uuid, integer, text, integer, integer, numeric) to service_role;
