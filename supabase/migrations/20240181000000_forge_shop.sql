-- BX3a (2026-12-23, Samuel: B = Wyrd cobra por el sitio, sin base del sitio; Mercado Pago; envío fijo). DB principal de Wyrd.
-- forge_shop_settings: llave de Mercado Pago CIFRADA (nunca sale), productos que se cobran (id del sitio → SKU de BiuBox → precio) y envío.
-- forge_shop_orders: pedidos con los datos de envío del comprador (datos personales: solo el servidor; el cliente los ve en su panel).
-- Los precios salen de aquí, nunca del navegador. El estado solo lo cambia el servidor tras preguntarle a Mercado Pago.
-- Aditiva: solo crea tablas. Sin políticas: solo service_role.
create table if not exists public.forge_shop_settings (
  project_id uuid primary key references public.forge_projects(id) on delete cascade,
  mp_token_enc text,
  mp_user_id text,
  mp_nickname text,
  catalog jsonb not null default '[]'::jsonb check (jsonb_typeof(catalog) = 'array'),
  shipping_fee numeric(12,2) not null default 0 check (shipping_fee >= 0),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.forge_shop_settings enable row level security;
revoke all on public.forge_shop_settings from anon, authenticated;

create table if not exists public.forge_shop_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.forge_projects(id) on delete cascade,
  number text not null,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  shipping numeric(12,2) not null default 0 check (shipping >= 0),
  total numeric(12,2) not null check (total > 0),
  currency text not null default 'MXN',
  buyer jsonb not null,
  status text not null default 'pendiente' check (status in ('pendiente', 'pagado')),
  mp_preference_id text,
  mp_payment_id text,
  paid_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now(),
  unique (project_id, number)
);
create index if not exists forge_shop_orders_recent_idx on public.forge_shop_orders (project_id, created_at desc);
create index if not exists forge_shop_orders_ip_idx on public.forge_shop_orders (ip_hash, created_at);
alter table public.forge_shop_orders enable row level security;
revoke all on public.forge_shop_orders from anon, authenticated;
comment on table public.forge_shop_orders is 'BX3a: pedidos cobrados por Wyrd (Mercado Pago). El estado solo lo cambia el servidor.';
