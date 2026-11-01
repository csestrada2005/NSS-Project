-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra filas ni columnas.
-- Cambia políticas: reemplaza «crm_group_messages: write» (ahora también exige kind = 'user'). No toca nada más.
-- Agrega disparadores en `deals` (al ganar) y en `profiles` (al recibir un rol de equipo): sólo INSERTAN en las tablas de
-- grupos y en `notifications`; no cambian filas de deals ni de profiles.
--
-- CRM de Nebu, bloque 3a (grupos y chat), 2026-11-02. Ver CRM.md.
--   · Al pasar un deal a closed_won (a mano o por el pago del anticipo de Stripe) se crea UN grupo con el nombre del proyecto:
--     entran el vendedor, todos los admins y todo finanzas; mensaje del sistema; aviso a cada uno. Los deals que ya estaban
--     ganados NO tienen grupo. El desarrollador lo agrega el admin después (se le avisa).
--   · Grupo «General» (kind = team): todo el equipo, y quien reciba un rol de equipo entra solo.
--   · «último leído» por persona + funciones para no leídos y para los nombres de los miembros (un vendedor no puede leer
--     los perfiles de otros, y no hace falta que pueda).
--   · Tiempo real: la tabla de mensajes se agrega a la publicación supabase_realtime (si existe). Las políticas de lectura
--     (RLS) siguen mandando: cada quien recibe sólo los mensajes de sus grupos.

alter table public.crm_groups add column deal_id uuid references public.deals(id) on delete set null;
create unique index crm_groups_one_per_deal on public.crm_groups (deal_id) where deal_id is not null;
create unique index crm_groups_one_general on public.crm_groups (kind, name) where kind = 'team' and name = 'General';

alter table public.crm_group_members add column last_read_at timestamptz not null default now();

-- Mensajes del sistema: sin autor, y sólo los escribe la base (la política exige kind = 'user').
alter table public.crm_group_messages alter column author_id drop not null;
alter table public.crm_group_messages add column kind text not null default 'user' check (kind in ('user', 'system'));
alter table public.crm_group_messages add constraint crm_group_messages_author_ck check (kind = 'system' or author_id is not null);
drop policy "crm_group_messages: write" on public.crm_group_messages;
create policy "crm_group_messages: write" on public.crm_group_messages for insert
  with check (kind = 'user' and author_id = auth.uid() and (public.crm_role() = 'admin' or public.crm_is_group_member(group_id)));

-- 1. Deal ganado -> grupo.
create or replace function public.crm_group_for_won_deal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare gid uuid;
begin
  if new.stage <> 'closed_won' then return null; end if;
  if tg_op = 'UPDATE' and old.stage is not distinct from new.stage then return null; end if;
  if exists (select 1 from public.crm_groups where deal_id = new.id) then return null; end if;

  insert into public.crm_groups (name, kind, deal_id, created_by)
  values (left(new.title, 120), 'project', new.id, new.user_id) returning id into gid;

  insert into public.crm_group_members (group_id, profile_id)
  select gid, id from (select new.user_id as id union select id from public.profiles where role in ('admin', 'finanzas')) m;

  insert into public.crm_group_messages (group_id, author_id, kind, body)
  values (gid, null, 'system',
    'Deal ganado: "' || new.title || '" por $' || trim(to_char(new.value, 'FM999,999,999,990'))
    || case when coalesce(new.monthly_amount, 0) > 0 then ', mensualidad $' || trim(to_char(new.monthly_amount, 'FM999,999,999,990')) else '' end
    || '. Aquí se coordina el proyecto.');

  insert into public.notifications (user_id, type, title, body, payload, read)
  select profile_id, 'group_created', 'Proyecto ganado', new.title, jsonb_build_object('group_id', gid), false
  from public.crm_group_members where group_id = gid;
  return null;
end;
$$;
drop trigger if exists crm_group_for_won_deal on public.deals;
create trigger crm_group_for_won_deal after insert or update of stage on public.deals
  for each row execute function public.crm_group_for_won_deal();

-- 2. Aviso a quien el admin agrega a un grupo (los miembros automáticos entran con added_by vacío: ya se les avisó).
create or replace function public.crm_notify_group_added()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.added_by is not null and new.profile_id <> new.added_by then
    insert into public.notifications (user_id, type, title, body, payload, read)
    select new.profile_id, 'group_added', 'Te agregaron a un grupo', g.name, jsonb_build_object('group_id', g.id), false
    from public.crm_groups g where g.id = new.group_id;
  end if;
  return null;
end;
$$;
drop trigger if exists crm_notify_group_added on public.crm_group_members;
create trigger crm_notify_group_added after insert on public.crm_group_members
  for each row execute function public.crm_notify_group_added();

-- 3. Grupo «General» del equipo.
do $$
declare adm uuid; gid uuid;
begin
  select id into adm from public.profiles where role = 'admin' order by created_at limit 1;
  if adm is not null and not exists (select 1 from public.crm_groups where kind = 'team' and name = 'General') then
    insert into public.crm_groups (name, kind, created_by) values ('General', 'team', adm) returning id into gid;
    insert into public.crm_group_members (group_id, profile_id) select gid, id from public.profiles where role is not null and role <> 'cliente';
    insert into public.crm_group_messages (group_id, author_id, kind, body) values (gid, null, 'system', 'Bienvenidos al grupo general del equipo.');
  end if;
end $$;

create or replace function public.crm_join_general()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare gid uuid;
begin
  if new.role is null or new.role = 'cliente' then return null; end if;
  select id into gid from public.crm_groups where kind = 'team' and name = 'General';
  if gid is not null then
    insert into public.crm_group_members (group_id, profile_id) values (gid, new.id) on conflict do nothing;
  end if;
  return null;
end;
$$;
drop trigger if exists crm_join_general on public.profiles;
create trigger crm_join_general after insert or update of role on public.profiles
  for each row execute function public.crm_join_general();

-- 4. Funciones de apoyo para las pantallas.
create or replace function public.crm_group_people(gid uuid)
returns table (profile_id uuid, full_name text, email text, role text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name, p.email, p.role
  from public.profiles p join public.crm_group_members m on m.profile_id = p.id
  where m.group_id = gid and (public.crm_role() = 'admin' or public.crm_is_group_member(gid))
$$;

create or replace function public.crm_mark_read(gid uuid)
returns void
language sql
security definer
set search_path = public
as $$ update public.crm_group_members set last_read_at = now() where group_id = gid and profile_id = auth.uid() $$;

create or replace function public.crm_unread_counts()
returns table (group_id uuid, unread integer)
language sql
stable
as $$
  select m.group_id, count(msg.id)::int
  from public.crm_group_members m
  left join public.crm_group_messages msg
    on msg.group_id = m.group_id and msg.created_at > m.last_read_at and msg.author_id is distinct from auth.uid()
  where m.profile_id = auth.uid()
  group by m.group_id
$$;

revoke all on function public.crm_group_people(uuid), public.crm_mark_read(uuid), public.crm_unread_counts() from public, anon;
grant execute on function public.crm_group_people(uuid), public.crm_mark_read(uuid), public.crm_unread_counts() to authenticated, service_role;

-- 5. Tiempo real (sólo si el proyecto tiene la publicación de Supabase).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'crm_group_messages') then
    alter publication supabase_realtime add table public.crm_group_messages;
  end if;
end $$;
