-- Migration: Pilates Brisa — clientes + reservas + RLS + helper functions
create table public.clientes (
  id         uuid        primary key default gen_random_uuid(),
  nombre     text        not null,
  email      text        not null unique,
  telefono   text,
  user_id    uuid        references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.clientes enable row level security;

create policy "admins manage clientes" on public.clientes
  for all to authenticated
  using  (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

create table public.reservas (
  id          uuid        primary key default gen_random_uuid(),
  cliente_id  uuid        not null references public.clientes(id) on delete cascade,
  clase       text        not null,
  fecha       date        not null,
  hora        text        not null,
  notas       text,
  estado      text        not null default 'pendiente'
                check (estado in ('pendiente', 'confirmada', 'cancelada')),
  created_at  timestamptz not null default now()
);

alter table public.reservas enable row level security;

create policy "admins manage reservas" on public.reservas
  for all to authenticated
  using  (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

create policy "cliente reads own reservas" on public.reservas
  for select to authenticated
  using (cliente_id = public.cliente_de(auth.uid()));

create or replace function public.cliente_de(_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.clientes where user_id = _user_id limit 1;
$$;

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
  if length(trim(p_nombre)) = 0 then
    raise exception 'nombre is required';
  end if;
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'email is invalid';
  end if;
  if length(trim(p_clase)) = 0 then
    raise exception 'clase is required';
  end if;

  insert into public.clientes (nombre, email, telefono)
  values (trim(p_nombre), lower(trim(p_email)), trim(p_telefono))
  on conflict (email) do nothing;

  select id
    into v_cliente_id
    from public.clientes
   where email = lower(trim(p_email))
   limit 1;

  if v_cliente_id is null then
    raise exception 'could not resolve cliente for email %', p_email;
  end if;

  insert into public.reservas (cliente_id, clase, fecha, hora, notas, estado)
  values (v_cliente_id, trim(p_clase), p_fecha, trim(p_hora), p_notas, 'pendiente')
  returning id into v_reserva_id;

  return v_reserva_id;
end;
$$;

grant execute on function public.crear_reserva(text, text, text, text, date, text, text)
  to anon;
