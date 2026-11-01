-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra filas ni columnas.
-- Cambia políticas de `revenue_targets`: borra TODAS las que tiene hoy (no se pudieron leer desde el repo) y deja dos.
--
-- CRM de Nebu, bloque 2b-3 (dashboard del vendedor), 2026-11-02. Ver CRM.md.
-- La meta del mes de cada vendedor vive en revenue_targets (user_id, year, month, target). Decisión de Samuel: la fija el
-- ADMIN (si la fijara el vendedor, la meta perdería sentido). El vendedor sólo lee la suya.

do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'revenue_targets' loop
    execute format('drop policy %I on public.revenue_targets', p.policyname);
  end loop;
end $$;
alter table public.revenue_targets enable row level security;

create policy "revenue_targets: read own" on public.revenue_targets for select
  using (public.crm_role() = 'admin' or user_id = auth.uid());
create policy "revenue_targets: admin write" on public.revenue_targets for all
  using (public.crm_role() = 'admin') with check (public.crm_role() = 'admin');
