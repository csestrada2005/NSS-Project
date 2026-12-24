-- BX3b (2026-12-24): los pedidos pagados de la tienda se mandan solos al almacén (BiuBox).
-- Solo agrega columnas (no borra ni cambia nada existente). Se aplica A MANO en la base principal de Wyrd.
--   fulfillment_status: null = no va al almacén (sin BiuBox o pedido anterior a BX3b) · 'pendiente' = por mandar / reintentando
--                       · 'enviado' = BiuBox lo recibió · 'rechazado' = BiuBox no lo aceptó (o no contestó en 24 h)
alter table public.forge_shop_orders
  add column if not exists fulfillment_status text check (fulfillment_status in ('pendiente', 'enviado', 'rechazado')),
  add column if not exists fulfillment_ref text,
  add column if not exists fulfillment_error text check (char_length(fulfillment_error) <= 300),
  add column if not exists fulfillment_attempts integer not null default 0 check (fulfillment_attempts >= 0),
  add column if not exists fulfillment_next_at timestamptz;

create index if not exists forge_shop_orders_fulfillment_due
  on public.forge_shop_orders (fulfillment_next_at) where fulfillment_status = 'pendiente';
