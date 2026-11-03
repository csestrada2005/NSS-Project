-- DB: principal de Wyrd (NO la de ningún fixture). No cambia nada existente: agrega 1 tabla.
--
-- CRM «Propuesta» del Plan NEBU, bloque A (2026-11-03): una propuesta por deal (transcript/notas, datos del cliente, las dos
-- mensualidades, las piezas incluidas y los textos del diagnóstico). Todo en pesos (MXN) más IVA.
--   · La ve y la edita el vendedor dueño del deal y el admin. Nadie más (el dev NO ve precios).
--   · `sent_at`/`sent_to`/`valid_until` los pone el SERVIDOR al enviar; `won_*` los pone el vendedor al marcar «Ganado» (forma de pago acordada).
--   · Los totales NO se guardan: se calculan de las dos mensualidades (src/utils/proposalPricing.js) para que nunca se desfasen.

create table public.crm_proposals (
  deal_id uuid primary key references public.deals(id) on delete cascade,
  transcript text not null default '' check (char_length(transcript) <= 60000),
  client_contact text not null default '' check (char_length(client_contact) <= 200),
  client_company text not null default '' check (char_length(client_company) <= 200),
  client_email text not null default '' check (char_length(client_email) <= 200),
  promo_monthly numeric not null default 25000 check (promo_monthly > 0 and promo_monthly <= 10000000),
  list_monthly numeric not null default 30000 check (list_monthly > 0 and list_monthly <= 10000000),
  valid_days integer not null default 5 check (valid_days between 1 and 60),
  components jsonb not null default '{"web":true,"sistema":true,"anuncios":true,"mejoras":true,"capacitacion":true}'::jsonb
    check (jsonb_typeof(components) = 'object'),
  diagnosis_said text not null default '' check (char_length(diagnosis_said) <= 8000),
  diagnosis_analysis text not null default '' check (char_length(diagnosis_analysis) <= 8000),
  ads_plan text not null default '' check (char_length(ads_plan) <= 4000),
  agency_note text not null default '' check (char_length(agency_note) <= 4000),
  sent_at timestamptz,
  sent_to text,
  valid_until date,
  won_scheme text check (won_scheme in ('tres', 'dos', 'contado')),
  won_price text check (won_price in ('promo', 'lista')),
  won_total numeric check (won_total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((won_scheme is null) = (won_price is null) and (won_scheme is null) = (won_total is null))
);

alter table public.crm_proposals enable row level security;
create policy "crm_proposals: owner or admin" on public.crm_proposals for all
  using (public.crm_role() = 'admin' or exists (select 1 from public.deals d where d.id = deal_id and d.user_id = auth.uid()))
  with check (public.crm_role() = 'admin' or exists (select 1 from public.deals d where d.id = deal_id and d.user_id = auth.uid()));

-- El vendedor no puede falsear el envío: sent_at/sent_to/valid_until sólo cambian desde el servidor (service_role) o el admin.
create or replace function public.crm_proposals_guard_sent()
returns trigger
language plpgsql
as $$
begin
  -- current_user = el rol de la sesión: `authenticated`/`anon` desde el navegador; el servidor entra con service_role.
  if current_user in ('authenticated', 'anon') and coalesce(public.crm_role(), '') <> 'admin' then
    if tg_op = 'INSERT' then
      new.sent_at := null; new.sent_to := null; new.valid_until := null;
    elsif new.sent_at is distinct from old.sent_at or new.sent_to is distinct from old.sent_to or new.valid_until is distinct from old.valid_until then
      raise exception 'sent fields are written by the server' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger crm_proposals_guard_sent before insert or update on public.crm_proposals
  for each row execute function public.crm_proposals_guard_sent();
