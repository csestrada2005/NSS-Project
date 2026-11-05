-- DB: principal de Wyrd (NO la de ningún fixture). Aditiva: 1 columna, 2 políticas, 1 disparador, 2 funciones y (si existe storage) 2 políticas de borrado.
-- No cambia ni borra ninguna política existente.
--
-- CRM «corregir errores», bloque 2 (cliente), 2026-11-05:
--   · Petición de cambio: el AUTOR la edita o la cancela mientras nadie haya publicado un avance DESPUÉS de ella (si ya se publicó
--     uno, el equipo pudo haber empezado: ya no se toca). Al editar queda `edited_at`.
--   · Archivo o enlace del cliente: ya había política para borrar la FILA (quien lo subió o el admin); faltaba poder quitar el archivo
--     del bucket. Se permite sólo si ya no hay fila que lo use (primero se borra el registro).
--   · Comprobante de transferencia: el cliente lo quita sólo mientras está «en revisión» (confirmado o rechazado, no).

-- 1. Peticiones de cambio -------------------------------------------------------------------------------------------------
alter table public.crm_change_requests add column if not exists edited_at timestamptz;

-- ¿Sigue «sin atender»? (nadie publicó un avance del proyecto después de la petición). security definer: no depende de las reglas de lectura.
create or replace function public.crm_change_request_is_open(rid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.crm_change_requests r
    where r.id = rid
      and not exists (select 1 from public.crm_project_updates u where u.group_id = r.group_id and u.created_at > r.created_at)
  );
$$;

create policy "crm_change_requests: author edit" on public.crm_change_requests for update
  using (author_id = auth.uid() and public.crm_change_request_is_open(id))
  with check (author_id = auth.uid());
create policy "crm_change_requests: author cancel" on public.crm_change_requests for delete
  using (author_id = auth.uid() and public.crm_change_request_is_open(id));

-- Al editar sólo cambia el texto: grupo, autor y fecha de creación no se pueden mover.
create or replace function public.crm_change_request_guard()
returns trigger
language plpgsql
as $$
begin
  new.group_id := old.group_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  new.edited_at := now();
  return new;
end;
$$;
drop trigger if exists crm_change_request_guard on public.crm_change_requests;
create trigger crm_change_request_guard before update on public.crm_change_requests
  for each row execute function public.crm_change_request_guard();

-- 2. Comprobantes ---------------------------------------------------------------------------------------------------------
-- El cliente del proyecto quita su comprobante mientras está en revisión. Devuelve la ruta para que el navegador borre el archivo.
create or replace function public.crm_proof_delete(p_proof uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare x record;
begin
  select id, group_id, path, status into x from public.crm_transfer_proofs where id = p_proof;
  if not found or not public.crm_is_group_client(x.group_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if x.status <> 'en_revision' then raise exception 'NOT_IN_REVIEW' using errcode = '22023'; end if;
  delete from public.crm_transfer_proofs where id = p_proof;
  return x.path;
end;
$$;
revoke all on function public.crm_proof_delete(uuid) from public;
grant execute on function public.crm_proof_delete(uuid) to authenticated;

-- ¿Algún registro todavía usa este archivo? (security definer: la tabla de comprobantes no tiene políticas de lectura para el cliente)
create or replace function public.crm_file_path_in_use(p_bucket text, p_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case p_bucket
    when 'client-files' then exists (select 1 from public.crm_client_files where path = p_path)
    when 'payment-proofs' then exists (select 1 from public.crm_transfer_proofs where path = p_path)
    else true
  end;
$$;
revoke all on function public.crm_file_path_in_use(text, text) from public;
grant execute on function public.crm_file_path_in_use(text, text) to authenticated;

-- 3. Quitar el archivo del bucket (sólo si ya no hay registro que lo use) ------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    execute $p$create policy "client-files: delete" on storage.objects for delete to authenticated
      using (bucket_id = 'client-files' and not public.crm_file_path_in_use('client-files', name)
        and (public.crm_role() = 'admin' or public.crm_is_group_client(((storage.foldername(name))[1])::uuid)))$p$;
    execute $p$create policy "payment-proofs: delete" on storage.objects for delete to authenticated
      using (bucket_id = 'payment-proofs' and not public.crm_file_path_in_use('payment-proofs', name)
        and public.crm_is_group_client(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;
