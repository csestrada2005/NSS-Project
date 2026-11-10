-- DB: principal de Wyrd (NO la de ningún fixture). ADITIVA: una columna con valor por defecto y una tabla nueva; no borra ni cambia
-- datos, políticas ni permisos existentes.
--
-- Por qué (2026-11-10, carril estático): el sitio puede venir de Claude como un zip de HTML + CSS + JS puros, sin nada que compilar.
--   forge_projects.kind     'generated' (los de hoy, por defecto) o 'static' (importado). Los proyectos que ya existen quedan 'generated'.
--   forge_site_files        índice de TODOS los archivos de un sitio importado (ruta exacta, tamaño, tipo y dónde vive: 'files' = texto
--                           en forge_files, 'bucket' = almacén «site-files», que el servidor crea solo, privado y sin transformar).
-- RLS: el dueño del proyecto LEE su índice; escribir es sólo del servidor (service_role se salta RLS; no hay políticas de escritura).
-- Quitarlo: drop table public.forge_site_files; alter table public.forge_projects drop column kind;

alter table public.forge_projects
  add column if not exists kind text not null default 'generated';

do $$ begin
  alter table public.forge_projects add constraint forge_projects_kind_check check (kind in ('generated', 'static'));
exception when duplicate_object then null;
end $$;

create table if not exists public.forge_site_files (
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  path text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  content_type text not null,
  stored_in text not null check (stored_in in ('files', 'bucket')),
  created_at timestamptz not null default now(),
  primary key (project_id, path)
);

alter table public.forge_site_files enable row level security;

drop policy if exists "forge_site_files: owner reads" on public.forge_site_files;
create policy "forge_site_files: owner reads" on public.forge_site_files
  for select using (exists (select 1 from public.forge_projects p where p.id = project_id and p.user_id = auth.uid()));
