-- TG2 (2026-12-24, Samuel: por ahora solo BiuBox y sin envío): cómo se entrega el pedido.
-- biubox = como hoy (se manda solo al almacén si BiuBox está conectado). ninguno = recoger en tienda o digital: sin dirección y sin costo de envío.
-- Solo agrega columnas (no borra ni cambia nada). Se aplica A MANO en la base principal de Wyrd.
alter table public.forge_shop_settings
  add column if not exists delivery text not null default 'biubox' check (delivery in ('biubox', 'ninguno'));
alter table public.forge_shop_orders
  add column if not exists delivery text check (delivery in ('biubox', 'ninguno'));
