-- BX4 (2026-12-24, Samuel eligió A): cuándo BiuBox avisó que canceló el pedido (aviso order.canceled). Ventas lo muestra
-- «Cancelado en el almacén» y la campana le recuerda al cliente devolver el dinero en Mercado Pago.
-- Solo agrega una columna vacía (no borra ni cambia nada). Se aplica A MANO en la base principal de Wyrd.
alter table public.forge_shop_orders
  add column if not exists canceled_at timestamptz;
