-- DB: principal de Wyrd (NO la de ningún fixture). ADITIVA: dos tablas y una función nuevas; no toca datos, políticas ni permisos existentes.
-- Requiere la migración 20240150 (forge_projects.kind) sólo por orden; no depende de ella.
--
-- Por qué (IA-1, 2026-11-12): un sitio no puede guardar una llave de IA. Cada proyecto tiene hasta 10 «funciones de IA»
-- (instrucciones, conocimiento del negocio, modelo y tipo); el servidor las aplica y el visitante sólo manda su entrada.
--   forge_site_ai        la función. RLS: el dueño lee; escribir sólo el servidor (service_role).
--   forge_site_ai_usage  llamadas y tokens por proyecto y día (para el tope diario y para cobrar después). RLS: el dueño lee.
--   forge_site_ai_bump   suma una llamada y sus tokens al día de forma atómica; sólo service_role.
-- El máximo de 10 funciones por proyecto lo aplica el servidor.
-- Quitarlo: drop function public.forge_site_ai_bump; drop table public.forge_site_ai_usage; drop table public.forge_site_ai;

create table if not exists public.forge_site_ai (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9-]{1,40}$'),
  kind text not null check (kind in ('chat', 'generate', 'extract')),
  instructions text not null check (char_length(instructions) <= 8000),
  knowledge text check (char_length(knowledge) <= 60000),
  model text not null default 'fast' check (model in ('fast', 'smart')),
  output_schema jsonb check (output_schema is null or (kind = 'extract' and pg_column_size(output_schema) <= 4096)),
  accepts_images boolean not null default false,
  max_output_tokens integer not null default 600 check (max_output_tokens between 1 and 2000),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name)
);

create table if not exists public.forge_site_ai_usage (
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  primary key (project_id, day)
);

alter table public.forge_site_ai enable row level security;
alter table public.forge_site_ai_usage enable row level security;

drop policy if exists "forge_site_ai: owner reads" on public.forge_site_ai;
create policy "forge_site_ai: owner reads" on public.forge_site_ai
  for select using (exists (select 1 from public.forge_projects p where p.id = project_id and p.user_id = auth.uid()));

drop policy if exists "forge_site_ai_usage: owner reads" on public.forge_site_ai_usage;
create policy "forge_site_ai_usage: owner reads" on public.forge_site_ai_usage
  for select using (exists (select 1 from public.forge_projects p where p.id = project_id and p.user_id = auth.uid()));

create or replace function public.forge_site_ai_bump(p_project uuid, p_day date, p_in bigint, p_out bigint)
returns void language sql security definer set search_path = public as $$
  insert into public.forge_site_ai_usage (project_id, day, calls, tokens_in, tokens_out)
  values (p_project, p_day, 1, p_in, p_out)
  on conflict (project_id, day) do update
    set calls = forge_site_ai_usage.calls + 1,
        tokens_in = forge_site_ai_usage.tokens_in + excluded.tokens_in,
        tokens_out = forge_site_ai_usage.tokens_out + excluded.tokens_out;
$$;

revoke all on function public.forge_site_ai_bump(uuid, date, bigint, bigint) from public, anon, authenticated;
grant execute on function public.forge_site_ai_bump(uuid, date, bigint, bigint) to service_role;
