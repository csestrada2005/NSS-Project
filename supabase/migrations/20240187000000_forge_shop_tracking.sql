-- RT1 (2026-12-24, Samuel: opción C/1): enlace a la página de rastreo de BiuBox de cada pedido (tracking_page_url de GET /orders/{n}).
-- Se manda al comprador en el correo «pedido pagado» y el cliente lo ve en Ventas. Solo enlaces https; null = sin página.
alter table public.forge_shop_orders
  add column if not exists tracking_url text check (tracking_url is null or (tracking_url ~ '^https://' and length(tracking_url) <= 500));
