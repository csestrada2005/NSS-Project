-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra filas ni columnas.
-- Cambia datos: las etapas 'prospecting' y 'qualification' de los deals de hoy pasan a 'proposal' (el lead ya se califica en
-- Leads, así que esas dos etapas sobraban). No toca políticas de deals, sólo AGREGA una para el admin.
--
-- CRM de Nebu, bloque 2b-2 (deal completo), 2026-11-02. Ver CRM.md.
--   · deals: mensualidad, deadline de entrega, fecha de cierre y motivo de pérdida.
--   · Etapas simples: proposal → negotiation → closed_won | closed_lost. Un trigger convierte prospecting/qualification en
--     proposal (así el código viejo o el servidor no pueden dejar etapas que ya no existen) y pone/quita closed_at.
--   · deal_stage_history: cada cambio de etapa queda registrado SOLO por trigger (también los del servidor, como el pago del
--     anticipo que marca closed_won). Nadie la escribe a mano.
--   · Admin ve y edita todos los deals (hoy cada quien sólo ve los suyos).

alter table public.deals
  add column if not exists monthly_amount numeric check (monthly_amount is null or monthly_amount >= 0),
  add column if not exists deadline date,
  add column if not exists closed_at timestamptz,
  add column if not exists lost_reason text;

-- Datos de hoy (antes de crear los triggers, para que no llenen el historial con este arreglo).
update public.deals set stage = 'proposal' where stage in ('prospecting', 'qualification');
update public.deals set closed_at = created_at where stage in ('closed_won', 'closed_lost') and closed_at is null;

create or replace function public.deals_stage_rules()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.stage in ('prospecting', 'qualification') then
    new.stage := 'proposal';
  end if;
  if new.stage in ('closed_won', 'closed_lost') then
    new.closed_at := coalesce(new.closed_at, now());
  else
    new.closed_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists deals_stage_rules on public.deals;
create trigger deals_stage_rules before insert or update on public.deals
  for each row execute function public.deals_stage_rules();

create table public.deal_stage_history (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  changed_by uuid references auth.users(id),   -- NULL = el servidor (p. ej. el pago del anticipo)
  created_at timestamptz not null default now()
);
create index deal_stage_history_deal_idx on public.deal_stage_history (deal_id, created_at);

create or replace function public.deals_log_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.deal_stage_history (deal_id, from_stage, to_stage, changed_by) values (new.id, null, new.stage, auth.uid());
  elsif new.stage is distinct from old.stage then
    insert into public.deal_stage_history (deal_id, from_stage, to_stage, changed_by) values (new.id, old.stage, new.stage, auth.uid());
  end if;
  return null;
end;
$$;
drop trigger if exists deals_log_stage on public.deals;
create trigger deals_log_stage after insert or update of stage on public.deals
  for each row execute function public.deals_log_stage();

alter table public.deal_stage_history enable row level security;
create policy "deal_stage_history: read" on public.deal_stage_history for select using (
  public.crm_role() = 'admin'
  or exists (select 1 from public.deals d where d.id = deal_stage_history.deal_id and d.user_id = auth.uid())
);

create policy "deals: admin all" on public.deals for all
  using (public.crm_role() = 'admin') with check (public.crm_role() = 'admin');
