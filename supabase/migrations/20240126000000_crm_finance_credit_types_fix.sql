-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No toca tablas ni datos: sólo reemplaza UNA función.
--
-- CRM de Nebu, corrección de Finanzas F2 (20240125), 2026-11-02.
--   · Error: crm_finance_projects contaba los créditos de Forge con type = 'spend', pero el cobro real que escribe deduct_credits
--     (20240109, la versión vigente) usa type = 'deduction'. Resultado: la pestaña «Proyectos» sólo veía el uso del admin y
--     subcontaba lo que los desarrolladores gastaron.
--   · Ahora cuenta todo consumo: 'deduction' (vigente), 'spend' (versión vieja de 20240108) y 'admin_usage' (uso del admin, que
--     no se cobra pero sí cuesta). Los créditos mostrados (credits_units) sólo suman lo cobrado: 'deduction' y 'spend'.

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
                       where t.project_id = fp.fid and t.type in ('deduction', 'spend', 'admin_usage')), 0) as credits_usd,
             coalesce((select sum(abs(t.amount_credits)) from public.forge_credit_transactions t
                       where t.project_id = fp.fid and t.type in ('deduction', 'spend')), 0) as credits_units,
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
