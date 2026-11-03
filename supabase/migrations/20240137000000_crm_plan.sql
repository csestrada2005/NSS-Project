-- DB: principal de Wyrd (NO la de ningún fixture). No cambia nada existente: agrega 3 tablas y 8 funciones.
--
-- CRM «Plan del cliente», 2026-11-03: UN panel por proyecto con las 5 piezas del Plan NEBU (web, sistema, anuncios, mejoras, capacitación)
-- más el reporte y la junta mensual. Qué se vendió sale de la propuesta (crm_proposals.components); el cliente SÓLO ve lo que se le vendió.
--   · Las tablas NO tienen políticas: nadie las lee ni escribe directo. Todo pasa por las funciones de abajo (security definer), que
--     deciden por rol: admin (todo), dev del grupo (ve; registra horas de mejoras), vendedor del grupo (ve), cliente del deal (ve, filtrado).
--   · Web y sistema NO se llenan a mano: su estado sale de Wyrd (sin proyecto = por_iniciar; con proyecto = en_forge; publicado = publicado);
--     el admin sólo puede marcarlos «listo» (entregado).
--   · Lo que ve el cliente NUNCA incluye: proveedor de anuncios, notas internas, dinero ni quién registró algo.

create table public.crm_plans (
  group_id uuid primary key references public.crm_groups(id) on delete cascade,
  start_date date not null,                       -- de aquí sale «Mes N»: por defecto, el día que se ganó el deal
  created_at timestamptz not null default now()
);

create table public.crm_plan_items (
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  component text not null check (component in ('web', 'sistema', 'anuncios', 'mejoras', 'capacitacion')),
  included boolean not null default true,
  status text not null default 'pendiente' check (status in ('pendiente', 'en_curso', 'listo')),
  provider text check (char_length(provider) <= 200),   -- INTERNO (a quién se le outsourcea los anuncios)
  detail text check (char_length(detail) <= 500),       -- lo ve el cliente (ej. «Inversión acordada: $500 USD al mes, la paga el cliente»)
  primary key (group_id, component)
);

create table public.crm_plan_entries (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  component text not null check (component in ('mejoras', 'capacitacion', 'reporte')),
  on_date date not null default current_date,
  hours numeric check (hours > 0 and hours <= 100),      -- sólo mejoras: horas gastadas de la bolsa de 8 al mes
  note text check (char_length(note) <= 500),            -- INTERNA
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check ((component = 'mejoras') = (hours is not null))
);
create index crm_plan_entries_group_idx on public.crm_plan_entries (group_id, on_date desc);

alter table public.crm_plans enable row level security;
alter table public.crm_plan_items enable row level security;
alter table public.crm_plan_entries enable row level security;
-- Sin políticas, a propósito.

-- 0. Qué es quien llama para ESTE grupo: 'admin' | 'dev' | 'vendedor' | 'client' | null.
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
    when exists (select 1 from public.crm_groups g join public.deals d on d.id = g.deal_id where g.id = gid and d.client_profile_id = auth.uid()) then 'client'
    else null
  end
$$;

-- 1. Crea el plan de un grupo (una vez): fecha de inicio = cierre del deal; piezas incluidas = las de la propuesta (todas, si no hay).
create or replace function public.crm_plan_ensure(gid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.crm_groups where id = gid and kind = 'project') then return; end if;
  insert into public.crm_plans (group_id, start_date)
  select gid, coalesce(d.closed_at::date, current_date)
  from public.crm_groups g left join public.deals d on d.id = g.deal_id where g.id = gid
  on conflict do nothing;
  insert into public.crm_plan_items (group_id, component, included)
  select gid, k, coalesce((p.components ->> k)::boolean, true)
  from unnest(array['web', 'sistema', 'anuncios', 'mejoras', 'capacitacion']) as k
  left join (select pr.components from public.crm_proposals pr join public.crm_groups g on g.deal_id = pr.deal_id where g.id = gid) p on true
  on conflict do nothing;
end;
$$;

-- 2. Estado de web/sistema: viene de Wyrd. Devuelve (proyecto de Wyrd, ¿publicado para el cliente?).
create or replace function public.crm_plan_forge(gid uuid)
returns table (forge_project_id uuid, published boolean)
language sql
stable
security definer
set search_path = public
as $$
  select (select coalesce(l.forge_project_id, v.forge_project_id)
          from (select 1) x
          left join public.crm_project_links l on l.group_id = gid
          left join public.crm_client_previews v on v.group_id = gid),
         exists (select 1 from public.crm_client_previews where group_id = gid)
$$;

-- 3. El panel de un grupo. null = sin acceso. El cliente recibe SÓLO lo vendido y sin datos internos.
create or replace function public.crm_plan_get(gid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_access text := public.crm_plan_access(gid);
  v_start date; v_forge uuid; v_pub boolean; v_client boolean; v_month integer; v_hours numeric;
begin
  if v_access is null or not exists (select 1 from public.crm_groups where id = gid and kind = 'project') then return null; end if;
  perform public.crm_plan_ensure(gid);
  v_client := v_access = 'client';
  select start_date into v_start from public.crm_plans where group_id = gid;
  select f.forge_project_id, f.published into v_forge, v_pub from public.crm_plan_forge(gid) f;
  v_month := greatest(1, (extract(year from age(current_date, v_start)) * 12 + extract(month from age(current_date, v_start)))::integer + 1);
  select coalesce(sum(hours), 0) into v_hours from public.crm_plan_entries
   where group_id = gid and component = 'mejoras' and date_trunc('month', on_date) = date_trunc('month', current_date);

  return jsonb_build_object(
    'access', v_access, 'start_date', v_start, 'month', v_month, 'hours_month', v_hours, 'hours_bag', 8,
    'forge_project_id', case when v_client or v_access = 'vendedor' then null else v_forge end,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object('component', i.component, 'included', i.included, 'status', i.status, 'detail', i.detail,
          'state', case when i.component in ('web', 'sistema')
                         then case when i.status = 'listo' then 'listo' when v_pub then 'publicado' when v_forge is not null then 'en_forge' else 'por_iniciar' end
                         else case i.status when 'listo' then 'listo' when 'en_curso' then 'en_curso' else 'pendiente' end end)
        || case when v_client then '{}'::jsonb else jsonb_build_object('provider', i.provider) end
        order by array_position(array['web', 'sistema', 'anuncios', 'mejoras', 'capacitacion'], i.component))
      from public.crm_plan_items i where i.group_id = gid and (i.included or not v_client)), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(
        case when v_client then jsonb_build_object('component', e.component, 'on_date', e.on_date)
             else jsonb_build_object('id', e.id, 'component', e.component, 'on_date', e.on_date, 'hours', e.hours, 'note', e.note, 'mine', e.created_by = auth.uid()) end
        order by e.on_date desc, e.created_at desc)
      from (select * from public.crm_plan_entries where group_id = gid and (not v_client or component in ('capacitacion', 'reporte'))
              and (not v_client or exists (select 1 from public.crm_plan_items i where i.group_id = gid and i.component = crm_plan_entries.component and i.included) or component = 'reporte')
            order by on_date desc, created_at desc limit 60) e), '[]'::jsonb));
end;
$$;

-- 4. La lista (admin, vendedor, dev): una fila por proyecto con el estado de cada pieza (para el semáforo).
create or replace function public.crm_plan_summaries()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare g record; out jsonb := '[]'::jsonb; one jsonb;
begin
  for g in select id, name from public.crm_groups where kind = 'project' order by created_at desc limit 300 loop
    if public.crm_plan_access(g.id) in ('admin', 'dev', 'vendedor') then
      one := public.crm_plan_get(g.id);
      out := out || jsonb_build_array(jsonb_build_object('group_id', g.id, 'name', g.name, 'month', one -> 'month',
        'items', (select coalesce(jsonb_agg(jsonb_build_object('component', x ->> 'component', 'included', (x ->> 'included')::boolean, 'state', x ->> 'state')), '[]'::jsonb) from jsonb_array_elements(one -> 'items') x)));
    end if;
  end loop;
  return out;
end;
$$;

-- 5. Escrituras. El admin cambia lo que haga falta; el dev sólo registra (y borra lo suyo de) horas de mejoras.
create or replace function public.crm_plan_set_item(gid uuid, p_component text, p_included boolean, p_status text, p_provider text, p_detail text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.crm_plan_access(gid) is distinct from 'admin' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform public.crm_plan_ensure(gid);
  update public.crm_plan_items set included = coalesce(p_included, included), status = coalesce(p_status, status),
         provider = nullif(btrim(p_provider), ''), detail = nullif(btrim(p_detail), '')
   where group_id = gid and component = p_component;
  if not found then raise exception 'BAD_COMPONENT' using errcode = '22023'; end if;
end;
$$;

create or replace function public.crm_plan_set_start(gid uuid, p_start date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.crm_plan_access(gid) is distinct from 'admin' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform public.crm_plan_ensure(gid);
  update public.crm_plans set start_date = p_start where group_id = gid;
end;
$$;

create or replace function public.crm_plan_add_entry(gid uuid, p_component text, p_on_date date, p_hours numeric, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_access text := public.crm_plan_access(gid); v_id uuid;
begin
  if v_access is null or v_access not in ('admin', 'dev') or (v_access = 'dev' and p_component <> 'mejoras') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform public.crm_plan_ensure(gid);
  insert into public.crm_plan_entries (group_id, component, on_date, hours, note)
  values (gid, p_component, coalesce(p_on_date, current_date), case when p_component = 'mejoras' then p_hours end, nullif(btrim(p_note), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.crm_plan_delete_entry(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare e record; v_access text;
begin
  select * into e from public.crm_plan_entries where id = p_id;
  if not found then return; end if;
  v_access := public.crm_plan_access(e.group_id);
  if v_access = 'admin' or (v_access = 'dev' and e.component = 'mejoras' and e.created_by = auth.uid()) then
    delete from public.crm_plan_entries where id = p_id;
  else
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.crm_plan_access(uuid), public.crm_plan_ensure(uuid), public.crm_plan_forge(uuid), public.crm_plan_get(uuid), public.crm_plan_summaries(),
  public.crm_plan_set_item(uuid, text, boolean, text, text, text), public.crm_plan_set_start(uuid, date), public.crm_plan_add_entry(uuid, text, date, numeric, text),
  public.crm_plan_delete_entry(uuid) from public;
grant execute on function public.crm_plan_get(uuid), public.crm_plan_summaries(), public.crm_plan_set_item(uuid, text, boolean, text, text, text),
  public.crm_plan_set_start(uuid, date), public.crm_plan_add_entry(uuid, text, date, numeric, text), public.crm_plan_delete_entry(uuid) to authenticated;
