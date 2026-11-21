-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. ADITIVA: 1 tabla nueva, 3 funciones nuevas; no toca nada existente.
-- CRM CN4 (2026-11-21): carpetas del admin y panel de desarrolladores.
--   · crm_wyrd_rules: UN texto («Reglas de Wyrd») que escribe el admin; lo leen admin y desarrolladores. Empieza vacío.
--   · crm_admin_folders(): sólo admin. Una fila por proyecto con lo que muestran las carpetas (por desarrollador y por vendedor).
--   · crm_dev_today(): admin o desarrollador. Sólo los proyectos de los que quien llama es MIEMBRO. Alimenta «Qué me toca».
--   «Pedido de cambio abierto» = nadie publicó un aviso (crm_project_updates) después de él (misma regla con la que el cliente puede corregirlo).
--   Los créditos gastados salen de forge_credit_transactions (unidades internas; la pantalla divide entre 100), igual que crm_finance_projects.

-- 1. Reglas de Wyrd ---------------------------------------------------------------------------------------------------------
create table public.crm_wyrd_rules (
  id boolean primary key default true check (id),      -- una sola fila
  body text not null default '' check (char_length(body) <= 20000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.crm_wyrd_rules (id) values (true);
alter table public.crm_wyrd_rules enable row level security;
create policy "crm_wyrd_rules: read" on public.crm_wyrd_rules for select
  using (public.crm_role() in ('admin', 'dev'));
-- Sin política de escritura: sólo la función de abajo (admin) puede cambiarlo.

create or replace function public.crm_wyrd_rules_save(p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.crm_role() is distinct from 'admin' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.crm_wyrd_rules set body = coalesce(p_body, ''), updated_by = auth.uid(), updated_at = now() where id;
end;
$$;
revoke all on function public.crm_wyrd_rules_save(text) from public;
grant execute on function public.crm_wyrd_rules_save(text) to authenticated;

-- 2. Carpetas del admin ---------------------------------------------------------------------------------------------------------
create or replace function public.crm_admin_folders()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare grp record;
begin
  if public.crm_role() is distinct from 'admin' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  for grp in select id from public.crm_groups where kind = 'project' loop perform public.crm_plan_ensure(grp.id); end loop;
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.name)
    from (
      select g.id as group_id, g.name,
        (select jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.email))
           from public.profiles p where p.id = g.created_by and p.role = 'vendedor') as seller,
        coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.email)) order by p.full_name)
           from public.crm_group_members m join public.profiles p on p.id = m.profile_id
           where m.group_id = g.id and p.role = 'dev'), '[]'::jsonb) as developers,
        greatest(1, (extract(year from age(current_date, pl.start_date)) * 12 + extract(month from age(current_date, pl.start_date)))::integer + 1) as plan_month,
        (select max(u.created_at) from public.crm_project_updates u where u.group_id = g.id) as last_update_at,
        (select count(*)::int from public.crm_change_requests r where r.group_id = g.id
           and not exists (select 1 from public.crm_project_updates u where u.group_id = g.id and u.created_at > r.created_at)) as open_requests,
        (select count(*)::int from public.crm_charges c where c.group_id = g.id and c.status = 'pending') as pending_charges,
        (select coalesce(sum(c.amount), 0) from public.crm_charges c where c.group_id = g.id and c.status = 'pending') as pending_amount,
        coalesce((select sum(abs(t.amount_credits)) from public.forge_credit_transactions t
                   join public.crm_project_links l on l.forge_project_id = t.project_id
                  where l.group_id = g.id and t.type in ('deduction', 'spend')), 0)::bigint as credits_units
      from public.crm_groups g left join public.crm_plans pl on pl.group_id = g.id
      where g.kind = 'project'
    ) x), '[]'::jsonb);
end;
$$;
revoke all on function public.crm_admin_folders() from public;
grant execute on function public.crm_admin_folders() to authenticated;

-- 3. «Qué me toca» -----------------------------------------------------------------------------------------------------------------
create or replace function public.crm_dev_today()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare grp record;
begin
  if public.crm_role() not in ('admin', 'dev') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  for grp in select id from public.crm_groups where kind = 'project' and public.crm_is_group_member(id) loop perform public.crm_plan_ensure(grp.id); end loop;
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.name)
    from (
      select g.id as group_id, g.name,
        coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'body', left(r.body, 200), 'created_at', r.created_at) order by r.created_at)
           from public.crm_change_requests r where r.group_id = g.id
            and not exists (select 1 from public.crm_project_updates u where u.group_id = g.id and u.created_at > r.created_at)), '[]'::jsonb) as open_requests,
        -- piezas del plan que faltan: incluidas y no «listo»; web/sistema ya publicadas esperan al admin, no al desarrollador.
        coalesce((select jsonb_agg(i.component order by array_position(array['web', 'sistema', 'anuncios', 'mejoras', 'capacitacion'], i.component))
           from public.crm_plan_items i
          where i.group_id = g.id and i.included and i.status <> 'listo'
            and not (i.component in ('web', 'sistema') and coalesce((select f.published from public.crm_plan_forge(g.id) f), false))), '[]'::jsonb) as plan_pending,
        greatest(0, 8 - coalesce((select sum(e.hours) from public.crm_plan_entries e where e.group_id = g.id and e.component = 'mejoras'
           and date_trunc('month', e.on_date) = date_trunc('month', current_date)), 0)) as hours_left,
        (select max(u.created_at) from public.crm_project_updates u where u.group_id = g.id) as last_update_at,
        -- sin aviso en 7 días; un proyecto recién creado cuenta desde su creación (nunca «hace 0 días» sin haber avisado).
        coalesce((select max(u.created_at) from public.crm_project_updates u where u.group_id = g.id), g.created_at) < now() - interval '7 days' as no_update_7d
      from public.crm_groups g
      where g.kind = 'project' and public.crm_is_group_member(g.id)
    ) x), '[]'::jsonb);
end;
$$;
revoke all on function public.crm_dev_today() from public;
grant execute on function public.crm_dev_today() to authenticated;
