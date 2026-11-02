-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: sólo agrega una tabla.
--
-- CRM de Nebu, bloque 7b (instrucciones por rol), 2026-11-02. Ver CRM.md.
--   · El admin escribe el texto de cada rol de equipo (el desarrollador NO: tiene su propio tutorial).
--   · Cada persona lee sólo el texto de SU rol; el admin lee y escribe todos.

create table public.crm_role_instructions (
  role text primary key check (role in ('vendedor', 'marketing', 'disenadora', 'finanzas', 'socio')),
  body text not null check (char_length(body) <= 20000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.crm_role_instructions enable row level security;

create policy "crm_role_instructions: read own role" on public.crm_role_instructions for select
  using (public.crm_role() = 'admin' or role = public.crm_role());
create policy "crm_role_instructions: admin write" on public.crm_role_instructions for all
  using (public.crm_role() = 'admin') with check (public.crm_role() = 'admin');
