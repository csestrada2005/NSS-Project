-- DB: principal de Wyrd (NO la de ningún fixture). No cambia nada existente: agrega 4 tablas, 1 columna a crm_charges, 1 bucket y 9 funciones.
--
-- CRM «Cobros del plan y transferencias», 2026-11-03.
--   · Cobros del plan: al ganarse el deal (y tener cliente), los cobros salen SOLOS de la forma de pago acordada en la propuesta
--       tres  -> 3 pagos iguales (hoy, +1 mes, +2 meses)      dos -> 2 pagos iguales (hoy, +1 mes)
--       contado -> 50% de anticipo (hoy) + 50% al entregar (+30 días)
--     Una sola vez por proyecto (crm_charge_plans): si luego borran un cobro, no se regenera.
--   · Transferencia: el cliente ve los datos bancarios, sube su comprobante y el cobro queda «en revisión» hasta que admin o finanzas
--     lo confirman. También pueden anotar un pago recibido sin comprobante. Al confirmar, el cobro y el pago quedan pagados.
--   · Datos bancarios: una sola fila (crm_bank_info) que capturan admin/finanzas en pantalla. NO viven en el código ni en esta migración.
--   · Las tablas nuevas NO tienen políticas de escritura: todo pasa por funciones (security definer) que deciden por rol.

alter table public.crm_charges add column method text check (method in ('tarjeta', 'transferencia'));

-- 1. Datos bancarios --------------------------------------------------------------------------------------------------
create table public.crm_bank_info (
  id boolean primary key default true check (id),
  bank text not null default '' check (char_length(bank) <= 100),
  holder text not null default '' check (char_length(holder) <= 200),
  account text not null default '' check (char_length(account) <= 40),
  card text not null default '' check (char_length(card) <= 40),
  clabe text not null default '' check (char_length(clabe) <= 40),
  concept_hint text not null default '' check (char_length(concept_hint) <= 200),
  updated_at timestamptz not null default now()
);
insert into public.crm_bank_info default values;
alter table public.crm_bank_info enable row level security;
create policy "crm_bank_info: read" on public.crm_bank_info for select using (public.crm_role() in ('admin', 'finanzas', 'cliente'));

create or replace function public.crm_bank_info_set(p_bank text, p_holder text, p_account text, p_card text, p_clabe text, p_hint text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.crm_bank_info set bank = btrim(p_bank), holder = btrim(p_holder), account = btrim(p_account), card = btrim(p_card),
    clabe = btrim(p_clabe), concept_hint = btrim(p_hint), updated_at = now() where id;
end;
$$;

-- 2. Cobros del plan ---------------------------------------------------------------------------------------------------
create table public.crm_charge_plans (
  group_id uuid primary key references public.crm_groups(id) on delete cascade,
  scheme text not null check (scheme in ('tres', 'dos', 'contado')),
  created_at timestamptz not null default now()
);
alter table public.crm_charge_plans enable row level security;
-- Sin políticas, a propósito.

-- Crea (una sola vez) los cobros de la forma de pago ganada. Devuelve cuántos creó. Es seguro llamarla las veces que sea.
create or replace function public.crm_charges_ensure(gid uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  g record; n integer; i integer; made integer := 0; total numeric; each_amt numeric; amt numeric; due date; concept text; pid uuid; cid uuid;
begin
  if not (public.crm_role() in ('admin', 'finanzas') or public.crm_is_group_member(gid) or public.crm_is_group_client(gid)) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select cg.name, d.id as deal_id, d.user_id, d.client_profile_id, p.won_scheme, p.won_total into g
  from public.crm_groups cg join public.deals d on d.id = cg.deal_id join public.crm_proposals p on p.deal_id = d.id
  where cg.id = gid and cg.kind = 'project';
  if not found or g.won_scheme is null or g.client_profile_id is null or coalesce(g.won_total, 0) <= 0 then return 0; end if;
  insert into public.crm_charge_plans (group_id, scheme) values (gid, g.won_scheme) on conflict do nothing;
  if not found then return 0; end if;        -- ya se crearon (o los está creando otra llamada al mismo tiempo)

  total := g.won_total;
  n := case g.won_scheme when 'tres' then 3 else 2 end;       -- contado también son 2 cobros: anticipo y liquidación
  each_amt := round(total / n, 2);
  for i in 1..n loop
    amt := case when i = n then total - each_amt * (n - 1) else each_amt end;
    if g.won_scheme = 'contado' then
      due := current_date + case when i = 1 then 0 else 30 end;
      concept := case when i = 1 then 'Anticipo 50% — ' else 'Liquidación 50% (al entregar) — ' end || g.name;
    else
      due := (current_date + make_interval(months => i - 1))::date;
      concept := 'Pago ' || i || ' de ' || n || ' — ' || g.name;
    end if;
    insert into public.payments (user_id, project_id, recipient_profile_id, amount, status, description, invoice_number, deal_id, due_date)
    values (g.user_id, null, g.client_profile_id, amt, 'pending', concept, 'PLAN-' || upper(left(gid::text, 6)) || '-' || i, g.deal_id, due)
    returning id into pid;
    insert into public.crm_charges (payment_id, group_id, deal_id, kind, concept, amount, status, due_date, created_by)
    values (pid, gid, g.deal_id, 'unico', concept, amt, 'pending', due, null) returning id into cid;
    insert into public.crm_payment_links (payment_id, group_id, created_by) values (pid, gid, null);
    made := made + 1;
  end loop;
  insert into public.notifications (user_id, type, title, body, payload, read)
  values (g.client_profile_id, 'charge_created', 'Tienes pagos pendientes', g.name || ': revisa tus pagos para ver cuánto y cuándo.', jsonb_build_object('group_id', gid), false);
  return made;
end;
$$;

-- 3. Comprobantes de transferencia --------------------------------------------------------------------------------------
create table public.crm_transfer_proofs (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid not null references public.crm_charges(id) on delete cascade,
  group_id uuid not null references public.crm_groups(id) on delete cascade,
  path text not null check (char_length(path) <= 300),
  file_name text not null check (char_length(file_name) <= 200),
  status text not null default 'en_revision' check (status in ('en_revision', 'confirmado', 'rechazado')),
  uploaded_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index crm_transfer_proofs_group_idx on public.crm_transfer_proofs (group_id, created_at desc);
alter table public.crm_transfer_proofs enable row level security;
-- Sin políticas, a propósito.

-- El cliente del proyecto anota que subió su comprobante (el archivo ya está en el bucket, carpeta = id del proyecto).
create or replace function public.crm_proof_add(p_charge uuid, p_path text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare c record; v uuid;
begin
  select id, group_id, concept, status into c from public.crm_charges where id = p_charge;
  if not found or not public.crm_is_group_client(c.group_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if c.status <> 'pending' then raise exception 'ALREADY_PAID' using errcode = '22023'; end if;
  if split_part(p_path, '/', 1) <> c.group_id::text then raise exception 'BAD_PATH' using errcode = '22023'; end if;
  insert into public.crm_transfer_proofs (charge_id, group_id, path, file_name) values (p_charge, c.group_id, p_path, left(p_name, 200)) returning id into v;
  insert into public.notifications (user_id, type, title, body, payload, read)
  select pr.id, 'proof_uploaded', 'Comprobante de transferencia por revisar', c.concept, jsonb_build_object('group_id', c.group_id, 'charge_id', p_charge), false
  from public.profiles pr where pr.role in ('admin', 'finanzas');
  return v;
end;
$$;

-- Lista de comprobantes de un proyecto. Staff (admin/finanzas): todo, con la ruta del archivo. Cliente: sólo estados, sin ruta.
create or replace function public.crm_proofs_list(gid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare staff boolean := public.crm_role() in ('admin', 'finanzas');
begin
  if not (staff or public.crm_is_group_client(gid)) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'charge_id', x.charge_id, 'status', x.status, 'file_name', x.file_name, 'created_at', x.created_at,
      'path', case when staff then x.path end) order by x.created_at desc)
    from public.crm_transfer_proofs x where x.group_id = gid
  ), '[]'::jsonb);
end;
$$;

-- Marca un cobro como pagado por transferencia (se haya subido comprobante o no). Admin o finanzas.
create or replace function public.crm_transfer_confirm(p_charge uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare c record; cl uuid;
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select id, group_id, payment_id, concept, amount, status into c from public.crm_charges where id = p_charge;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  if c.status = 'paid' then return; end if;
  update public.crm_charges set status = 'paid', paid_at = now(), method = 'transferencia' where id = p_charge;
  update public.payments set status = 'paid' where id = c.payment_id;
  update public.crm_transfer_proofs set status = 'confirmado' where charge_id = p_charge and status = 'en_revision';
  insert into public.crm_group_messages (group_id, author_id, kind, body) values (c.group_id, null, 'system', 'Pago recibido por transferencia: ' || c.concept || '.');
  select d.client_profile_id into cl from public.crm_groups g join public.deals d on d.id = g.deal_id where g.id = c.group_id;
  if cl is not null then
    insert into public.notifications (user_id, type, title, body, payload, read)
    values (cl, 'charge_paid', 'Pago recibido', c.concept, jsonb_build_object('group_id', c.group_id, 'charge_id', p_charge), false);
  end if;
end;
$$;

create or replace function public.crm_proof_reject(p_proof uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare x record; cl uuid;
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.crm_transfer_proofs set status = 'rechazado' where id = p_proof and status = 'en_revision' returning * into x;
  if not found then return; end if;
  select d.client_profile_id into cl from public.crm_groups g join public.deals d on d.id = g.deal_id where g.id = x.group_id;
  if cl is not null then
    insert into public.notifications (user_id, type, title, body, payload, read)
    values (cl, 'proof_rejected', 'No pudimos confirmar tu comprobante', 'Sube uno nuevo o escríbenos.', jsonb_build_object('group_id', x.group_id, 'charge_id', x.charge_id), false);
  end if;
end;
$$;

-- Anota un pago recibido que no tenía cobro (ya pagado, no se le manda nada al cliente más que el aviso). Admin o finanzas.
create or replace function public.crm_charge_record_paid(gid uuid, p_amount numeric, p_concept text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare g record; pid uuid; cid uuid; label text := left(btrim(p_concept), 200);
begin
  if public.crm_role() not in ('admin', 'finanzas') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 or label = '' then raise exception 'BAD_INPUT' using errcode = '22023'; end if;
  select d.id as deal_id, d.user_id, d.client_profile_id into g from public.crm_groups cg join public.deals d on d.id = cg.deal_id where cg.id = gid and cg.kind = 'project';
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  if g.client_profile_id is null then raise exception 'NO_CLIENT' using errcode = '22023'; end if;
  insert into public.payments (user_id, project_id, recipient_profile_id, amount, status, description, invoice_number, deal_id, due_date)
  values (g.user_id, null, g.client_profile_id, p_amount, 'paid', label, 'TRF-' || floor(extract(epoch from now()))::text, g.deal_id, current_date) returning id into pid;
  insert into public.crm_charges (payment_id, group_id, deal_id, kind, concept, amount, status, due_date, paid_at, method, created_by)
  values (pid, gid, g.deal_id, 'unico', label, p_amount, 'paid', current_date, now(), 'transferencia', auth.uid()) returning id into cid;
  insert into public.crm_payment_links (payment_id, group_id, created_by) values (pid, gid, auth.uid());
  insert into public.notifications (user_id, type, title, body, payload, read)
  values (g.client_profile_id, 'charge_paid', 'Pago recibido', label, jsonb_build_object('group_id', gid, 'charge_id', cid), false);
  return cid;
end;
$$;

-- 4. Bucket privado de comprobantes (10 MB; PDF e imágenes). Ruta: <group_id>/<archivo>. Sólo si existe el esquema storage.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('payment-proofs', 'payment-proofs', false, 10485760, array['application/pdf','image/png','image/jpeg','image/webp'])
    on conflict (id) do nothing;
    execute $p$create policy "payment-proofs: insert" on storage.objects for insert to authenticated
      with check (bucket_id = 'payment-proofs' and public.crm_is_group_client(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "payment-proofs: read" on storage.objects for select to authenticated
      using (bucket_id = 'payment-proofs' and (public.crm_role() in ('admin', 'finanzas') or public.crm_is_group_client(((storage.foldername(name))[1])::uuid)))$p$;
  end if;
end $$;

revoke all on function public.crm_bank_info_set(text, text, text, text, text, text), public.crm_charges_ensure(uuid), public.crm_proof_add(uuid, text, text),
  public.crm_proofs_list(uuid), public.crm_transfer_confirm(uuid), public.crm_proof_reject(uuid), public.crm_charge_record_paid(uuid, numeric, text) from public;
grant execute on function public.crm_bank_info_set(text, text, text, text, text, text), public.crm_charges_ensure(uuid), public.crm_proof_add(uuid, text, text),
  public.crm_proofs_list(uuid), public.crm_transfer_confirm(uuid), public.crm_proof_reject(uuid), public.crm_charge_record_paid(uuid, numeric, text) to authenticated;
