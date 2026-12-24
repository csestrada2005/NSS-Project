-- TG1 (2026-12-24, Samuel: Tienda general A): la tienda de Wyrd cobra con Mercado Pago o con Stripe.
-- Solo agrega columnas (no borra ni cambia nada). provider = con qué cobra hoy (mercadopago por defecto: las tiendas de hoy no cambian).
-- La llave de Stripe va CIFRADA como la de Mercado Pago (nunca sale). Se aplica A MANO en la base principal de Wyrd.
alter table public.forge_shop_settings
  add column if not exists provider text not null default 'mercadopago' check (provider in ('mercadopago', 'stripe')),
  add column if not exists stripe_key_enc text,
  add column if not exists stripe_account text;
alter table public.forge_shop_orders
  add column if not exists pay_provider text check (pay_provider in ('mercadopago', 'stripe')),
  add column if not exists stripe_session_id text;
-- Pedidos de Stripe sin pagar: Wyrd los revisa cada 5 minutos (Stripe no avisa solo sin configurar algo más).
create index if not exists forge_shop_orders_stripe_pending_idx on public.forge_shop_orders (created_at)
  where status = 'pendiente' and pay_provider = 'stripe';
