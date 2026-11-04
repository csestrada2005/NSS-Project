-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: 2 columnas en crm_transfer_proofs y 1 función nueva (sobrecarga de crm_proof_add).
--
-- CRM «Requiero factura», 2026-11-04.
--   · El cliente que paga por transferencia puede marcar «Requiero factura» y dar sus datos fiscales (RFC, razón social, CP, régimen,
--     uso de CFDI, correo). Viajan CON el comprobante; el aviso a admin/finanzas dice «Requiere factura».
--   · No se borra ni se cambia nada: crm_proof_add(uuid, text, text) sigue existiendo para pestañas con la versión anterior abierta.
--   · Los comprobantes anteriores quedan como «no requiere factura».

alter table public.crm_transfer_proofs
  add column needs_invoice boolean not null default false,
  add column invoice jsonb;

create or replace function public.crm_proof_add(p_charge uuid, p_path text, p_name text, p_invoice jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  c record; v uuid; inv jsonb := null; rfc text; razon text; cp text; reg text; uso text; mail text;
begin
  select id, group_id, concept, status into c from public.crm_charges where id = p_charge;
  if not found or not public.crm_is_group_client(c.group_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if c.status <> 'pending' then raise exception 'ALREADY_PAID' using errcode = '22023'; end if;
  if split_part(p_path, '/', 1) <> c.group_id::text then raise exception 'BAD_PATH' using errcode = '22023'; end if;

  if p_invoice is not null and p_invoice <> 'null'::jsonb then
    rfc := upper(btrim(coalesce(p_invoice->>'rfc', '')));
    razon := btrim(coalesce(p_invoice->>'razon_social', ''));
    cp := btrim(coalesce(p_invoice->>'cp', ''));
    reg := btrim(coalesce(p_invoice->>'regimen', ''));
    uso := btrim(coalesce(p_invoice->>'uso_cfdi', ''));
    mail := lower(btrim(coalesce(p_invoice->>'email', '')));
    if rfc !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' or cp !~ '^[0-9]{5}$' or mail !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
       or char_length(razon) not between 1 and 200 or char_length(reg) not between 1 and 200 or char_length(uso) not between 1 and 200
       or char_length(mail) > 200 then
      raise exception 'BAD_INVOICE' using errcode = '22023';
    end if;
    inv := jsonb_build_object('rfc', rfc, 'razon_social', razon, 'cp', cp, 'regimen', reg, 'uso_cfdi', uso, 'email', mail);
  end if;

  insert into public.crm_transfer_proofs (charge_id, group_id, path, file_name, needs_invoice, invoice)
    values (p_charge, c.group_id, p_path, left(p_name, 200), inv is not null, inv) returning id into v;
  insert into public.notifications (user_id, type, title, body, payload, read)
  select pr.id, 'proof_uploaded', 'Comprobante de transferencia por revisar', c.concept || case when inv is not null then ' · Requiere factura' else '' end,
    jsonb_build_object('group_id', c.group_id, 'charge_id', p_charge, 'needs_invoice', inv is not null), false
  from public.profiles pr where pr.role in ('admin', 'finanzas');
  return v;
end;
$$;

-- Misma lista de siempre + needs_invoice (todos) e invoice (sólo staff: son datos fiscales).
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
      'path', case when staff then x.path end, 'needs_invoice', x.needs_invoice, 'invoice', case when staff then x.invoice end) order by x.created_at desc)
    from public.crm_transfer_proofs x where x.group_id = gid
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.crm_proof_add(uuid, text, text, jsonb) from public;
grant execute on function public.crm_proof_add(uuid, text, text, jsonb) to authenticated;
