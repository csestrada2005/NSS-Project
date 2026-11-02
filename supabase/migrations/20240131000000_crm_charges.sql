-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: agrega 2 tablas.
--
-- CRM de Nebu, Cobro con Stripe (mensualidades y pagos únicos), 2026-11-02. Ver CRM.md.
--   · crm_charges: un «cobro» del CRM = un renglón de `payments` (lo que ya ven el cliente, Finanzas y el Analista) + el dato de Stripe.
--     Lo crea el SERVIDOR (admin o finanzas lo piden) y lo marca pagado el webhook de Stripe; nadie lo escribe desde el navegador.
--   · kind 'mensualidad' lleva el mes (period, día 1) y sólo puede haber UNA por proyecto y mes (índice único).
--   · crm_stripe_events: los avisos de Stripe ya procesados (para que un reintento no duplique nada). Sin políticas: sólo el servidor.
--   · Todo en pesos (MXN).

create table public.crm_charges (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references public.payments(id) on delete cascade,
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  deal_id uuid references public.deals(id) on delete set null,
  kind text not null check (kind in ('unico', 'mensualidad')),
  period date check (period is null or extract(day from period) = 1),
  concept text not null check (char_length(concept) between 1 and 200),
  amount numeric not null check (amount > 0 and amount <= 10000000),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  due_date date,
  stripe_session_id text,
  stripe_payment_intent text,
  paid_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check ((kind = 'mensualidad') = (period is not null)),
  check ((status = 'paid') = (paid_at is not null))
);
create unique index crm_charges_one_month on public.crm_charges (group_id, period) where kind = 'mensualidad';
create index crm_charges_group_idx on public.crm_charges (group_id, created_at desc);

create table public.crm_stripe_events (
  event_id text primary key,
  type text,
  created_at timestamptz not null default now()
);

alter table public.crm_charges enable row level security;
alter table public.crm_stripe_events enable row level security;

-- Leen: admin y finanzas, el equipo del proyecto (el vendedor ve si su cliente ya pagó) y el cliente del proyecto.
create policy "crm_charges: read" on public.crm_charges for select
  using (public.crm_role() in ('admin', 'finanzas') or public.crm_is_group_member(group_id) or public.crm_is_group_client(group_id));
-- Sin políticas de escritura en crm_charges ni de nada en crm_stripe_events: sólo el servidor (llave de servidor) las toca.
