-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: agrega 2 tablas, SÓLO para el admin.
--
-- CRM de Nebu, Agente analista, 2026-11-02. Ver CRM.md.
--   · crm_analyst_reports: cada corrida del Analista (hallazgos de las reglas fijas + lectura de la IA + cuánto costó). La escribe
--     el SERVIDOR con la llave de servidor; el admin sólo la lee.
--   · crm_analyst_dismissed: los hallazgos que el admin marcó como «atendidos» (por su clave estable); el siguiente reporte no
--     los repite.
--   · Nadie más que el admin ve estas tablas. El Analista nunca modifica datos del CRM.

create table public.crm_analyst_reports (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  findings jsonb not null default '[]'::jsonb check (jsonb_typeof(findings) = 'array'),
  summary text,
  ai_status text not null check (ai_status in ('ok', 'failed')),
  tokens_input integer not null default 0 check (tokens_input >= 0),
  tokens_output integer not null default 0 check (tokens_output >= 0),
  cost_usd numeric not null default 0 check (cost_usd >= 0)
);
create index crm_analyst_reports_created_idx on public.crm_analyst_reports (created_at desc);

create table public.crm_analyst_dismissed (
  key text primary key check (char_length(key) between 1 and 200),
  dismissed_by uuid default auth.uid() references auth.users(id),
  dismissed_at timestamptz not null default now()
);

alter table public.crm_analyst_reports enable row level security;
alter table public.crm_analyst_dismissed enable row level security;
create policy "crm_analyst_reports: admin read" on public.crm_analyst_reports for select
  using (public.crm_role() = 'admin');
create policy "crm_analyst_dismissed: admin all" on public.crm_analyst_dismissed for all
  using (public.crm_role() = 'admin') with check (public.crm_role() = 'admin');
-- Los reportes no tienen política de escritura: sólo el servidor (llave de servidor) los crea.
