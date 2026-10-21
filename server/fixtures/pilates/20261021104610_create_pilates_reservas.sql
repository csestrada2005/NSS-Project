-- Migration: create clientes and reservas tables for Pilates Brisa
-- Roles (roles, user_roles, has_role) are installed by Wyrd — never redefined here.

-- ============================================================
-- TABLE: clientes
-- Personal data → NO 'wyrd:read=public' comment (stays private)
-- ============================================================
create table public.clientes (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        references auth.users(id) on delete set null,
  nombre     text        not null,
  email      text        unique not null,
  telefono   text,
  created_at timestamptz not null default now()
);

alter table public.clientes enable row level security;

-- Admins can do everything on clientes
create policy "admins manage clientes" on public.clientes
  for all to authenticated
  using  (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- Wyrd will add wyrd_cliente_clientes_leer_propias for the client panel

-- ============================================================
-- TABLE: reservas
-- Private by default — no 'wyrd:read=public' comment
-- ============================================================
create table public.reservas (
  id         uuid        primary key default gen_random_uuid(),
  cliente_id uuid        not null references public.clientes(id) on delete cascade,
  clase      text        not null check (clase in ('Pilates Reformer', 'Pilates Mat', 'Pilates Prenatal')),
  fecha      date        not null,
  hora       text        not null,
  notas      text,
  estado     text        not null default 'pendiente'
               check (estado in ('pendiente', 'confirmada', 'cancelada')),
  created_at timestamptz not null default now()
);

alter table public.reservas enable row level security;

-- Admins can do everything on reservas
create policy "admins manage reservas" on public.reservas
  for all to authenticated
  using  (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- Anonymous visitors may NOT insert directly into reservas.
-- All public booking goes through crear_reserva() (SECURITY DEFINER).
-- The policy below is intentionally absent for anon direct insert;
-- the function runs as definer and bypasses RLS.

-- Wyrd will add wyrd_cliente_reservas_leer_propias for the client panel

-- ============================================================
-- FUNCTION: crear_reserva
-- SECURITY DEFINER so it can bypass RLS for the anon caller.
-- Validates inputs, upserts clientes, inserts reservas.
-- Granted ONLY to anon (public form) — authenticated uses the
-- admin panel directly.
-- ============================================================
create or replace function public.crear_reserva(
  p_nombre   text,
  p_email    text,
  p_telefono text,
  p_clase    text,
  p_fecha    date,
  p_hora     text,
  p_notas    text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cliente_id uuid;
  v_reserva_id uuid;
begin
  -- Validate: nombre must not be empty
  if p_nombre is null or trim(p_nombre) = '' then
    raise exception 'El nombre no puede estar vacío.';
  end if;

  -- Validate: email format
  if p_email is null or p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'El correo electrónico no es válido.';
  end if;

  -- Validate: clase must be one of the three allowed values
  if p_clase not in ('Pilates Reformer', 'Pilates Mat', 'Pilates Prenatal') then
    raise exception 'La clase "%" no es válida. Las opciones son: Pilates Reformer, Pilates Mat, Pilates Prenatal.', p_clase;
  end if;

  -- Upsert cliente: insert if email is new, otherwise keep existing row
  insert into public.clientes (nombre, email, telefono)
  values (trim(p_nombre), lower(trim(p_email)), trim(p_telefono))
  on conflict (email) do nothing;

  -- Read the cliente id (covers both the just-inserted and the pre-existing row)
  select id into v_cliente_id
  from public.clientes
  where email = lower(trim(p_email));

  if v_cliente_id is null then
    raise exception 'No se pudo crear o encontrar la clienta con el correo %.', p_email;
  end if;

  -- Insert reserva with estado = 'pendiente'
  insert into public.reservas (cliente_id, clase, fecha, hora, notas, estado)
  values (v_cliente_id, p_clase, p_fecha, p_hora, p_notas, 'pendiente')
  returning id into v_reserva_id;

  return v_reserva_id;
end;
$$;

-- Grant execute only to anon (public booking form)
-- Authenticated users (admins, clientes) manage reservas through the panel.
revoke execute on function public.crear_reserva(text, text, text, text, date, text, text) from public;
grant  execute on function public.crear_reserva(text, text, text, text, date, text, text) to   anon;