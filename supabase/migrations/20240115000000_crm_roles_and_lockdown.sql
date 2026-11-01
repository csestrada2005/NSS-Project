-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No borra datos.
-- Cambia políticas: cada DROP POLICY de abajo es un permiso que sobraba o era demasiado ancho.
--
-- CRM de Nebu, bloque 1 (cimientos), 2026-11-01. Evidencia (pg_policies / pg_constraint de la DB principal):
--   · profiles_role_check sólo aceptaba admin / vendedor / dev / cliente.
--   · protect_profile_privileges dejaba a cualquiera pasar de rol vacío a 'cliente' por su cuenta (rama b),
--     o sea que cualquier registrado entraba al CRM como cliente sin invitación.
--   · deals: `client_can_update_for_revision` y `users_own_deals` (ALL) dejaban al cliente cambiar valor,
--     etapa, deposit_paid o borrar su deal desde el navegador.
--   · deal_revisions: `client_can_view_and_revise` (ALL) igual.
--   · payments: `users_see_own_payments` (ALL, incluye recipient_profile_id) dejaba al cliente marcar su pago
--     como pagado; `payments: staff *` dejaba a cualquier admin/dev/vendedor leer y editar los pagos de todos.
-- Todo lo que el cliente hace sobre un deal (enviar, revisar, aceptar) ya pasa por el servidor con llave de
-- servicio (server.js /api/deals/*), así que no pierde nada. Los pagos propios (user_id) siguen por
-- `Users can manage own payments`; el admin ve y edita todos.

-- 1. Roles nuevos (el CHECK se amplía; los datos existentes siguen cumpliéndolo).
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','vendedor','dev','cliente','marketing','disenadora','finanzas','socio'));

-- 2. Sin autoservicio de 'cliente': el rol sólo lo pone el servidor (aprobación de admin o invitación).
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  jwt_role text := auth.jwt() ->> 'role';
begin
  if new.role is not distinct from old.role
     and new.role_approved is not distinct from old.role_approved then
    return new;
  end if;

  -- servidor con llave de servicio, o SQL Editor / migraciones (sin JWT)
  if jwt_role is null or jwt_role = 'service_role' then
    return new;
  end if;

  raise exception 'role and role_approved can only be changed by the server'
    using errcode = '42501';
end;
$$;

-- 3. El cliente sólo LEE su deal y sus revisiones (el servidor escribe).
drop policy "client_can_update_for_revision" on public.deals;
drop policy "users_own_deals" on public.deals;
drop policy "client_can_view_and_revise" on public.deal_revisions;
create policy "deal_revisions: client read" on public.deal_revisions
  for select using (
    auth.uid() = (select d.client_profile_id from public.deals d where d.id = deal_revisions.deal_id)
  );

-- 4. Pagos: el destinatario sólo lee (`users_view_own_payments` ya lo cubre); el staff ya no ve los de otros.
drop policy "users_see_own_payments" on public.payments;
drop policy "payments: staff read" on public.payments;
drop policy "payments: staff update" on public.payments;
drop policy "payments: staff write" on public.payments;
create policy "payments: admin all" on public.payments
  for all
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
