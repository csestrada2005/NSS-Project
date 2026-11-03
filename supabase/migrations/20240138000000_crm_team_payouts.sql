-- DB: principal de Wyrd (NO la de ningún fixture). No cambia nada existente: agrega 1 tabla y 5 funciones.
--
-- CRM «Pagos al equipo», 2026-11-03: lo que Nebu le paga a cada dev ($2,000 por proyecto, por adelantado) y a cada vendedor (comisión).
--   · La tabla NO tiene políticas: todo pasa por funciones (security definer) que deciden por rol.
--   · Admin y finanzas: ven todo, registran pagos (por pagar o ya pagados), marcan pagado, aprueban o borran.
--   · Dev y vendedor: ven SÓLO los suyos. El dev además puede «pedir» uno (queda 'solicitado' hasta que se apruebe); el vendedor no pide.
--   · Nadie más (cliente, marketing, socio...) ve ni toca esto.

create table public.crm_team_payouts (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric not null check (amount > 0 and amount <= 1000000),
  concept text not null check (char_length(concept) between 1 and 200),
  status text not null default 'por_pagar' check (status in ('solicitado', 'por_pagar', 'pagado')),
  paid_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check ((status = 'pagado') = (paid_at is not null))
);
create index crm_team_payouts_person_idx on public.crm_team_payouts (person_id, created_at desc);
alter table public.crm_team_payouts enable row level security;
-- Sin políticas, a propósito.

-- Lista: admin y finanzas ven todos (con nombre y rol); dev y vendedor sólo los suyos.
create or replace function public.crm_team_payouts_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare r text := public.crm_role();
begin
  if r not in ('admin', 'finanzas', 'dev', 'vendedor') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'person_id', x.person_id, 'person_name', coalesce(p.full_name, p.email), 'person_role', p.role,
      'concept', x.concept, 'amount', x.amount, 'status', x.status, 'paid_at', x.paid_at, 'created_at', x.created_at) order by x.created_at desc)
    from public.crm_team_payouts x join public.profiles p on p.id = x.person_id
    where r in ('admin', 'finanzas') or x.person_id = auth.uid()
  ), '[]'::jsonb);
end;
$$;

-- Admin o finanzas registran un pago a un dev o vendedor (por pagar o ya pagado).
create or replace function public.crm_team_payout_add(p_person uuid, p_amount numeric, p_concept text, p_paid boolean)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v uuid;
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_person and role in ('dev', 'vendedor')) then raise exception 'NOT_PAYABLE' using errcode = '22023'; end if;
  insert into public.crm_team_payouts (person_id, amount, concept, status, paid_at)
  values (p_person, p_amount, btrim(p_concept), case when p_paid then 'pagado' else 'por_pagar' end, case when p_paid then now() end)
  returning id into v;
  return v;
end;
$$;

-- El dev pide un pago para sí mismo: queda 'solicitado'. (El vendedor no pide: su comisión la decide el equipo.)
create or replace function public.crm_team_payout_request(p_amount numeric, p_concept text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v uuid;
begin
  if public.crm_role() <> 'dev' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  insert into public.crm_team_payouts (person_id, amount, concept, status) values (auth.uid(), p_amount, btrim(p_concept), 'solicitado') returning id into v;
  return v;
end;
$$;

-- Admin o finanzas: 'por_pagar' (aprobar una solicitud) o 'pagado'.
create or replace function public.crm_team_payout_set_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_status not in ('por_pagar', 'pagado') then raise exception 'BAD_STATUS' using errcode = '22023'; end if;
  update public.crm_team_payouts set status = p_status, paid_at = case when p_status = 'pagado' then coalesce(paid_at, now()) end where id = p_id;
end;
$$;

-- Admin o finanzas borran (una solicitud rechazada o un error de captura).
create or replace function public.crm_team_payout_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  delete from public.crm_team_payouts where id = p_id;
end;
$$;

revoke all on function public.crm_team_payouts_list(), public.crm_team_payout_add(uuid, numeric, text, boolean), public.crm_team_payout_request(numeric, text),
  public.crm_team_payout_set_status(uuid, text), public.crm_team_payout_delete(uuid) from public;
grant execute on function public.crm_team_payouts_list(), public.crm_team_payout_add(uuid, numeric, text, boolean), public.crm_team_payout_request(numeric, text),
  public.crm_team_payout_set_status(uuid, text), public.crm_team_payout_delete(uuid) to authenticated;
