-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra filas ni columnas.
-- Cambia políticas de `contacts`: el bloque de abajo borra TODAS las que tiene hoy y deja las nuevas (hoy nadie las ve en el
-- repo; la DB las tiene desde antes del rediseño). Es un cambio de permisos, no de datos.
--
-- CRM de Nebu, bloque 2a (base del núcleo), 2026-11-02. Ver CRM.md.
--   1. Leads dentro de `contacts` (opción A de Samuel): un lead es un contacto en el «pozo» (in_pool) sin dueño. Un
--      vendedor lo TOMA con claim_lead(): pasa a ser suyo y sale del pozo para los demás. Los contactos de hoy quedan con
--      su creador como dueño (ninguno cae al pozo). La pantalla vieja de contactos sigue insertando con user_id y sigue
--      funcionando: el dueño se pone solo.
--   2. Grupos, miembros y mensajes (cada grupo lo ve quien está en él; el admin ve todos).
--   3. Tareas (el admin manda a cualquiera; cada rol anota las suyas).
--   4. Encuesta del perfil (member_profiles): nombre, edad, CV, personalidad. Sólo la persona y el admin.
-- Las pantallas llegan en el 2b/3/4; aquí sólo bodegas y reglas de quién ve qué.

-- 0. Quién es quien llama (security definer: evita recursión con las políticas de `profiles`).
create or replace function public.crm_role()
returns text
language sql
stable
security definer
set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

-- 1. Leads / contactos --------------------------------------------------------------------------------------------
alter table public.contacts
  add column if not exists company text,
  add column if not exists project_summary text,
  add column if not exists source text,
  add column if not exists in_pool boolean not null default false,
  add column if not exists owner_id uuid references auth.users(id),
  add column if not exists claimed_at timestamptz;

update public.contacts set owner_id = user_id where owner_id is null and not in_pool;

create index if not exists contacts_owner_idx on public.contacts (owner_id);
create index if not exists contacts_pool_idx on public.contacts (in_pool) where in_pool;

-- El dueño se pone solo: la pantalla vieja sólo manda user_id.
create or replace function public.contacts_set_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.in_pool then
    new.owner_id := null;
  else
    new.owner_id := coalesce(new.owner_id, new.user_id);
  end if;
  return new;
end;
$$;
drop trigger if exists contacts_set_owner on public.contacts;
create trigger contacts_set_owner before insert on public.contacts
  for each row execute function public.contacts_set_owner();

-- Sólo el admin, el servidor o claim_lead()/release_lead() cambian dueño, pozo, creador o fecha de tomado.
create or replace function public.contacts_guard_owner()
returns trigger
language plpgsql
set search_path = public
as $$
declare jwt_role text := auth.jwt() ->> 'role';
begin
  if new.owner_id is not distinct from old.owner_id
     and new.in_pool is not distinct from old.in_pool
     and new.user_id is not distinct from old.user_id
     and new.claimed_at is not distinct from old.claimed_at then
    return new;
  end if;
  if jwt_role is null or jwt_role = 'service_role'
     or public.crm_role() = 'admin'
     or current_setting('nebu.claiming', true) = '1' then
    return new;
  end if;
  raise exception 'owner_id, in_pool, user_id and claimed_at can only be changed with claim_lead / release_lead or by an admin'
    using errcode = '42501';
end;
$$;
drop trigger if exists contacts_guard_owner on public.contacts;
create trigger contacts_guard_owner before update on public.contacts
  for each row execute function public.contacts_guard_owner();

-- Tomar un lead del pozo: atómico (dos vendedores a la vez: gana uno, el otro recibe error).
create or replace function public.claim_lead(p_id uuid)
returns public.contacts
language plpgsql
security definer
set search_path = public
as $$
declare r public.contacts;
begin
  -- coalesce: un usuario sin rol (crm_role() NULL) debe fallar aquí, no pasar (NULL NOT IN (...) no es verdadero)
  if auth.uid() is null or coalesce(public.crm_role(), '') not in ('vendedor', 'admin') then
    raise exception 'only sellers can take leads' using errcode = '42501';
  end if;
  perform set_config('nebu.claiming', '1', true);
  update public.contacts
     set owner_id = auth.uid(), in_pool = false, claimed_at = now()
   where id = p_id and in_pool and owner_id is null
  returning * into r;
  perform set_config('nebu.claiming', '0', true);
  if r.id is null then
    raise exception 'lead_not_available' using errcode = 'P0001';
  end if;
  return r;
end;
$$;

-- Devolver un lead al pozo (el dueño o el admin).
create or replace function public.release_lead(p_id uuid)
returns public.contacts
language plpgsql
security definer
set search_path = public
as $$
declare r public.contacts;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform set_config('nebu.claiming', '1', true);
  update public.contacts
     set owner_id = null, in_pool = true, claimed_at = null
   where id = p_id and not in_pool and (owner_id = auth.uid() or public.crm_role() = 'admin')
  returning * into r;
  perform set_config('nebu.claiming', '0', true);
  if r.id is null then
    raise exception 'lead_not_releasable' using errcode = 'P0001';
  end if;
  return r;
end;
$$;

revoke all on function public.claim_lead(uuid) from public, anon;
revoke all on function public.release_lead(uuid) from public, anon;
grant execute on function public.claim_lead(uuid) to authenticated, service_role;
grant execute on function public.release_lead(uuid) to authenticated, service_role;
grant execute on function public.crm_role() to authenticated, service_role;

-- Políticas de contacts: se borran las de hoy (sean cuales sean) y quedan estas cuatro.
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'contacts' loop
    execute format('drop policy %I on public.contacts', p.policyname);
  end loop;
end $$;
alter table public.contacts enable row level security;

create policy "contacts: read" on public.contacts for select using (
  public.crm_role() in ('admin', 'dev')
  or owner_id = auth.uid()
  or user_id = auth.uid()
  or (in_pool and owner_id is null and public.crm_role() = 'vendedor')
  or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))      -- el cliente lee su propia ficha por correo
);
create policy "contacts: insert" on public.contacts for insert with check (
  user_id = auth.uid()
  and public.crm_role() in ('admin', 'dev', 'vendedor', 'marketing', 'socio')
);
create policy "contacts: update" on public.contacts for update
  using (public.crm_role() = 'admin' or owner_id = auth.uid())
  with check (public.crm_role() = 'admin' or owner_id = auth.uid());
create policy "contacts: delete" on public.contacts for delete
  using (public.crm_role() = 'admin' or owner_id = auth.uid());

-- 2. Grupos, miembros y mensajes ----------------------------------------------------------------------------------
create table public.crm_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null default 'project' check (kind in ('project', 'team')),
  project_id uuid,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.crm_group_members (
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  profile_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (group_id, profile_id)
);
create table public.crm_group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  author_id uuid not null references auth.users(id),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index crm_group_messages_group_idx on public.crm_group_messages (group_id, created_at);
create index crm_group_members_profile_idx on public.crm_group_members (profile_id);

create or replace function public.crm_is_group_member(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from public.crm_group_members where group_id = gid and profile_id = auth.uid()) $$;
grant execute on function public.crm_is_group_member(uuid) to authenticated, service_role;

alter table public.crm_groups enable row level security;
alter table public.crm_group_members enable row level security;
alter table public.crm_group_messages enable row level security;

create policy "crm_groups: read" on public.crm_groups for select
  using (public.crm_role() = 'admin' or public.crm_is_group_member(id));
create policy "crm_groups: admin write" on public.crm_groups for all
  using (public.crm_role() = 'admin') with check (public.crm_role() = 'admin' and created_by = auth.uid());

create policy "crm_group_members: read" on public.crm_group_members for select
  using (public.crm_role() = 'admin' or public.crm_is_group_member(group_id));
create policy "crm_group_members: admin write" on public.crm_group_members for all
  using (public.crm_role() = 'admin') with check (public.crm_role() = 'admin');

create policy "crm_group_messages: read" on public.crm_group_messages for select
  using (public.crm_role() = 'admin' or public.crm_is_group_member(group_id));
create policy "crm_group_messages: write" on public.crm_group_messages for insert
  with check (author_id = auth.uid() and (public.crm_role() = 'admin' or public.crm_is_group_member(group_id)));
create policy "crm_group_messages: admin delete" on public.crm_group_messages for delete
  using (public.crm_role() = 'admin');

-- 3. Tareas --------------------------------------------------------------------------------------------------------
create table public.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  detail text,
  created_by uuid not null references auth.users(id),
  assigned_to uuid not null references auth.users(id),
  status text not null default 'pendiente' check (status in ('pendiente', 'en_curso', 'hecha', 'cancelada')),
  due_date date,
  project_id uuid,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index crm_tasks_assigned_idx on public.crm_tasks (assigned_to, status);

-- Fuera del admin, nadie cambia quién la creó ni a quién se asignó.
create or replace function public.crm_tasks_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare jwt_role text := auth.jwt() ->> 'role';
begin
  if jwt_role is null or jwt_role = 'service_role' or public.crm_role() = 'admin' then
    return new;
  end if;
  if new.created_by is distinct from old.created_by or new.assigned_to is distinct from old.assigned_to then
    raise exception 'created_by and assigned_to can only be changed by an admin' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger crm_tasks_guard before update on public.crm_tasks
  for each row execute function public.crm_tasks_guard();

alter table public.crm_tasks enable row level security;
create policy "crm_tasks: read" on public.crm_tasks for select
  using (public.crm_role() = 'admin' or created_by = auth.uid() or assigned_to = auth.uid());
create policy "crm_tasks: insert" on public.crm_tasks for insert with check (
  created_by = auth.uid()
  and (public.crm_role() = 'admin'
       or (assigned_to = auth.uid() and public.crm_role() in ('dev', 'vendedor', 'marketing', 'disenadora', 'finanzas', 'socio')))
);
create policy "crm_tasks: update" on public.crm_tasks for update
  using (public.crm_role() = 'admin' or assigned_to = auth.uid() or created_by = auth.uid())
  with check (public.crm_role() = 'admin' or assigned_to = auth.uid() or created_by = auth.uid());
create policy "crm_tasks: delete" on public.crm_tasks for delete
  using (public.crm_role() = 'admin' or (created_by = auth.uid() and assigned_to = auth.uid()));

-- 4. Encuesta del perfil ------------------------------------------------------------------------------------------
create table public.member_profiles (
  profile_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  age integer check (age is null or age between 14 and 100),
  cv_url text,
  personality jsonb not null default '{}'::jsonb,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.member_profiles enable row level security;
create policy "member_profiles: read" on public.member_profiles for select
  using (public.crm_role() = 'admin' or profile_id = auth.uid());
create policy "member_profiles: insert" on public.member_profiles for insert with check (
  profile_id = auth.uid() and public.crm_role() in ('dev', 'vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'admin')
);
create policy "member_profiles: update" on public.member_profiles for update
  using (public.crm_role() = 'admin' or profile_id = auth.uid())
  with check (public.crm_role() = 'admin' or profile_id = auth.uid());
