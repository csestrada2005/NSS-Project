-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra ni cambia nada existente.
-- Agrega la tabla crm_project_updates (+ RLS) y un disparador que sólo INSERTA un mensaje de sistema en el grupo del proyecto.
--
-- CRM de Nebu, bloque 5 (panel de desarrolladores), 2026-11-02. Ver CRM.md.
--   · Un «update» es un avance corto que escribe el desarrollador de un proyecto (un grupo kind = 'project').
--   · Lo escribe sólo un dev que sea miembro del grupo (o un admin). Lo leen los miembros del grupo y los admins.
--   · Al guardarse, el grupo recibe un mensaje de sistema: el vendedor lo ve en el chat sin hacer nada. El panel del cliente
--     (bloque 6) leerá esta misma tabla, no el chat interno.

create table public.crm_project_updates (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  author_id uuid not null references auth.users(id),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index crm_project_updates_group_idx on public.crm_project_updates (group_id, created_at desc);

alter table public.crm_project_updates enable row level security;

create policy "crm_project_updates: read" on public.crm_project_updates for select
  using (public.crm_role() = 'admin' or public.crm_is_group_member(group_id));
create policy "crm_project_updates: write" on public.crm_project_updates for insert
  with check (
    author_id = auth.uid()
    and (public.crm_role() = 'admin' or (public.crm_role() = 'dev' and public.crm_is_group_member(group_id)))
    and exists (select 1 from public.crm_groups g where g.id = group_id and g.kind = 'project')
  );

create or replace function public.crm_update_to_group()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare who text;
begin
  select coalesce(nullif(full_name, ''), email, 'Desarrollador') into who from public.profiles where id = new.author_id;
  insert into public.crm_group_messages (group_id, author_id, kind, body)
  values (new.group_id, null, 'system', 'Update de ' || who || ': ' || new.body);
  return null;
end;
$$;
drop trigger if exists crm_update_to_group on public.crm_project_updates;
create trigger crm_update_to_group after insert on public.crm_project_updates
  for each row execute function public.crm_update_to_group();
