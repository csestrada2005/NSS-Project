-- BX3b-C (2026-12-24, Samuel eligió C): cuántas piezas de cada producto acepta un pedido, por tienda (antes fijo en 50).
-- Solo agrega una columna con valor por defecto (no borra ni cambia nada). Se aplica A MANO en la base principal de Wyrd.
alter table public.forge_shop_settings
  add column if not exists max_qty integer not null default 50 check (max_qty between 1 and 999);
