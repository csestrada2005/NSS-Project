-- SOCIO (2026-12-12, Samuel: A + A1). DB principal de Wyrd (NO la de ningún fixture). Aditiva: no borra ni cambia filas existentes.
-- Otra persona en el panel del cliente: el socio ve y hace lo mismo que el cliente principal (deals.client_profile_id) en ESE proyecto.
--   · Tabla crm_deal_partners: la escribe solo el servidor (invitar / quitar, admin). El socio lee sus propias filas.
--   · crm_is_group_client y crm_plan_access aceptan también al socio → avances, versión, cambios, archivos, plan, transcripts, cobros,
--     comprobantes y factura (todo eso ya pasa por crm_is_group_client).
--   · Propuesta (deal_revisions) y pagos (payments, por deal_id): lectura para el socio.
--   · Avisos: cada aviso al cliente principal que lleva group_id se copia a los socios de ese proyecto.

create table if not exists public.crm_deal_partners (
  deal_id uuid not null references public.deals(id) on delete cascade,
  profile_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (deal_id, profile_id)
);
create index if not exists crm_deal_partners_profile_idx on public.crm_deal_partners (profile_id);
alter table public.crm_deal_partners enable row level security;
drop policy if exists "crm_deal_partners: admin all" on public.crm_deal_partners;
create policy "crm_deal_partners: admin all" on public.crm_deal_partners for all
  using (public.crm_role() = 'admin') with check (public.crm_role() = 'admin');
drop policy if exists "crm_deal_partners: own read" on public.crm_deal_partners;
create policy "crm_deal_partners: own read" on public.crm_deal_partners for select using (profile_id = auth.uid());

create or replace function public.crm_is_group_client(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.crm_groups g join public.deals d on d.id = g.deal_id
    where g.id = gid and (d.client_profile_id = auth.uid()
      or exists (select 1 from public.crm_deal_partners p where p.deal_id = d.id and p.profile_id = auth.uid()))
  )
$$;

create or replace function public.crm_plan_access(gid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.crm_role() = 'admin' then 'admin'
    when public.crm_role() = 'dev' and public.crm_is_group_member(gid) then 'dev'
    when public.crm_role() = 'vendedor' and public.crm_is_group_member(gid) then 'vendedor'
    when public.crm_is_group_client(gid) then 'client'
    else null
  end
$$;

drop policy if exists "deal_revisions: partner read" on public.deal_revisions;
create policy "deal_revisions: partner read" on public.deal_revisions for select
  using (exists (select 1 from public.crm_deal_partners p where p.deal_id = deal_revisions.deal_id and p.profile_id = auth.uid()));

drop policy if exists "payments: partner read" on public.payments;
create policy "payments: partner read" on public.payments for select
  using (deal_id is not null and exists (select 1 from public.crm_deal_partners p where p.deal_id = payments.deal_id and p.profile_id = auth.uid()));

-- Copia a los socios los avisos del cliente principal. Solo con group_id bien formado: un payload raro nunca rompe el aviso original.
create or replace function public.crm_notify_deal_partners()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.payload->>'group_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
  insert into public.notifications (user_id, type, title, body, payload, read)
  select p.profile_id, new.type, new.title, new.body, new.payload, false
  from public.crm_groups g
  join public.deals d on d.id = g.deal_id
  join public.crm_deal_partners p on p.deal_id = d.id
  where g.id = (new.payload->>'group_id')::uuid and d.client_profile_id = new.user_id and p.profile_id <> new.user_id;
  return null;
end;
$$;
drop trigger if exists crm_notify_deal_partners on public.notifications;
create trigger crm_notify_deal_partners after insert on public.notifications
  for each row execute function public.crm_notify_deal_partners();
