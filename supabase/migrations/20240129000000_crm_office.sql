-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: agrega 2 tablas y 4 funciones.
--
-- CRM de Nebu, Oficina virtual, 2026-11-02. Ver CRM.md.
--   · Mide TIEMPO ACTIVO del equipo (no clientes) en Wyrd y en el CRM: quién, dónde (proyecto de Wyrd o sección del CRM) y cuánto.
--     Nunca guarda lo que se escribe, capturas ni páginas fuera de la app.
--   · El navegador avisa «sigo aquí» cada minuto SÓLO mientras la persona está activa (pestaña visible y se movió en los últimos
--     5 min). crm_ping une los avisos seguidos (hueco < 3 min, mismo lugar) en una sesión: duración = último aviso - inicio.
--     Es una medida de piso: el primer minuto de cada sesión no cuenta.
--   · Decisión de Samuel: TODO el equipo ve quién está conectado y en qué (crm_office_now); las HORAS las ven sólo la propia
--     persona y el admin (crm_office_hours). Se guardan 90 días de sesiones y luego sólo totales por día (crm_work_rollup).
--   · Sólo las funciones escriben y leen datos de otras personas.

create table public.crm_work_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('studio', 'crm')),
  forge_project_id uuid,
  section text check (section is null or char_length(section) <= 60),
  started_at timestamptz not null default now(),
  last_ping timestamptz not null default now(),
  check (last_ping >= started_at)
);
create index crm_work_sessions_user_idx on public.crm_work_sessions (user_id, last_ping desc);
create index crm_work_sessions_ping_idx on public.crm_work_sessions (last_ping);

create table public.crm_work_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('studio', 'crm')),
  context_key text not null,
  forge_project_id uuid,
  section text,
  seconds integer not null check (seconds >= 0),
  primary key (user_id, day, kind, context_key)
);

alter table public.crm_work_sessions enable row level security;
alter table public.crm_work_daily enable row level security;
create policy "crm_work_sessions: own or admin read" on public.crm_work_sessions for select
  using (public.crm_role() = 'admin' or user_id = auth.uid());
create policy "crm_work_daily: own or admin read" on public.crm_work_daily for select
  using (public.crm_role() = 'admin' or user_id = auth.uid());
-- Sin políticas de escritura: sólo las funciones (security definer) escriben.

-- 1. «Sigo aquí». Un cliente o alguien sin rol no se mide (se ignora sin error).
create or replace function public.crm_ping(p_kind text, p_project uuid default null, p_section text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r public.crm_work_sessions%rowtype; v_section text;
begin
  if auth.uid() is null or coalesce(public.crm_role(), 'cliente') = 'cliente' then return; end if;
  if p_kind not in ('studio', 'crm') then raise exception 'invalid kind'; end if;
  v_section := nullif(left(trim(coalesce(p_section, '')), 60), '');
  if p_kind = 'studio' then v_section := null; else p_project := null; end if;

  select * into r from public.crm_work_sessions where user_id = auth.uid() order by last_ping desc limit 1 for update;
  if found and r.last_ping > now() - interval '3 minutes' and r.kind = p_kind
     and r.forge_project_id is not distinct from p_project and r.section is not distinct from v_section then
    update public.crm_work_sessions set last_ping = now() where id = r.id;
  else
    insert into public.crm_work_sessions (user_id, kind, forge_project_id, section) values (auth.uid(), p_kind, p_project, v_section);
  end if;
end;
$$;

-- 2. Quién está conectado ahora y dónde (lo ve todo el equipo, no el cliente).
create or replace function public.crm_office_now()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.crm_role(), 'cliente') = 'cliente' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', coalesce(nullif(p.full_name, ''), p.email), 'role', p.role,
             'kind', s.kind, 'project_id', s.forge_project_id, 'project_name', f.name, 'section', s.section,
             'since', s.started_at, 'last_ping', s.last_ping) order by p.full_name nulls last)
    from (select distinct on (user_id) * from public.crm_work_sessions where last_ping > now() - interval '3 minutes' order by user_id, last_ping desc) s
    join public.profiles p on p.id = s.user_id and p.role is not null and p.role <> 'cliente'
    left join public.forge_projects f on f.id = s.forge_project_id), '[]'::jsonb);
end;
$$;

-- 3. Horas por persona, lugar y proyecto en un rango de días. El admin ve a todos; los demás sólo lo suyo.
create or replace function public.crm_office_hours(p_from date, p_to date, p_tz text default 'America/Mexico_City')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_admin boolean;
begin
  if coalesce(public.crm_role(), 'cliente') = 'cliente' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_admin := public.crm_role() = 'admin';
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', coalesce(nullif(p.full_name, ''), p.email), 'role', p.role,
             'kind', x.kind, 'project_id', x.forge_project_id, 'project_name', f.name, 'section', x.section, 'seconds', x.seconds)
             order by p.full_name nulls last, x.seconds desc)
    from (
      select user_id, kind, forge_project_id, section, sum(secs)::bigint as seconds
      from (
        select s.user_id, s.kind, s.forge_project_id, s.section, extract(epoch from (s.last_ping - s.started_at)) as secs
        from public.crm_work_sessions s
        where (s.started_at at time zone p_tz)::date between p_from and p_to
        union all
        select d.user_id, d.kind, d.forge_project_id, d.section, d.seconds
        from public.crm_work_daily d where d.day between p_from and p_to
      ) u
      where v_admin or user_id = auth.uid()
      group by user_id, kind, forge_project_id, section
      having sum(secs) > 0
    ) x
    join public.profiles p on p.id = x.user_id
    left join public.forge_projects f on f.id = x.forge_project_id), '[]'::jsonb);
end;
$$;

-- 4. Retención: las sesiones de más de p_keep_days pasan a totales por día y se borran (todo en una transacción).
create or replace function public.crm_work_rollup(p_keep_days integer default 90, p_tz text default 'America/Mexico_City')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  if coalesce(public.crm_role(), '') <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_keep_days is null or p_keep_days < 30 then raise exception 'keep at least 30 days'; end if;
  insert into public.crm_work_daily (user_id, day, kind, context_key, forge_project_id, section, seconds)
  select s.user_id, (s.started_at at time zone p_tz)::date, s.kind, coalesce(s.forge_project_id::text, s.section, ''), s.forge_project_id, s.section,
         round(sum(extract(epoch from (s.last_ping - s.started_at))))::integer
  from public.crm_work_sessions s
  where s.last_ping < now() - make_interval(days => p_keep_days)
  group by 1, 2, 3, 4, 5, 6
  on conflict (user_id, day, kind, context_key) do update set seconds = public.crm_work_daily.seconds + excluded.seconds;
  delete from public.crm_work_sessions where last_ping < now() - make_interval(days => p_keep_days);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.crm_ping(text, uuid, text), public.crm_office_now(), public.crm_office_hours(date, date, text), public.crm_work_rollup(integer, text) from public, anon;
grant execute on function public.crm_ping(text, uuid, text), public.crm_office_now(), public.crm_office_hours(date, date, text), public.crm_work_rollup(integer, text) to authenticated, service_role;
