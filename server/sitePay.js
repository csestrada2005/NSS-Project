// ---------------------------------------------------------------------------
// WN2 — Cobros en sitios importados (2026-11-24, decisiones de Samuel).
//
// Wyrd trae UNA función de cobro fija («wyrd-pago»), escrita y probada aquí, que se despliega en el Supabase DEL SITIO.
// La IA del editor no escribe código de cobro: solo dice con `pay_setup` de qué tabla salen los productos y qué columnas son
// id, nombre y precio. El servidor lo valida contra la base real, crea la tabla de pedidos y despliega la función.
//   - La llave es la del dueño del sitio y vive en SUS secretos (Ajustes → Secretos o el chat): la función la lee con
//     Deno.env.get; Wyrd nunca la ve.
//   - Los precios salen de la tabla, nunca del navegador. El estado del pedido solo lo cambia la función.
//   - Quién compra lo decide el dueño (WN3): solo con cuenta (por defecto) o cualquiera (`guest`, deja su correo).
//     El invitado llega a la función con la llave pública del sitio (verify_jwt sigue encendido; comprobado en Juul).
//     Invitado solo con SITE_PAY_GUEST_ENABLED=1 en Wyrd, con topes por IP y por sitio dentro de la función.
//   - El código de la función se guarda en forge_files (no en el índice del sitio: no se publica) para que
//     Ajustes → Secretos sepa qué llave pide.
// ---------------------------------------------------------------------------

export const PAY_FN_SLUG = 'wyrd-pago';
export const PAY_FN_PATH = `supabase/functions/${PAY_FN_SLUG}/index.ts`;
export const PAY_ORDERS_TABLE = 'wyrd_pedidos';
export const PAY_PROVIDERS = { mercadopago: 'MERCADOPAGO_ACCESS_TOKEN', stripe: 'STRIPE_SECRET_KEY' };
export const PAY_LIMITS = { lines: 30, qty: 50, guestPerIpHour: 10, guestPerSiteDay: 300 };

const PRICE_TYPES = new Set(['numeric', 'integer']);
const ID_TYPES = new Set(['uuid', 'integer', 'text']);
const PRODUCT_ACCESS = new Set(['catalog', 'private']);   // las tablas con datos de visitantes no son catálogos de productos

/** Valida `pay_setup` contra el esquema real del sitio → { errors, config }. */
export function planPaySetup(input, schema, { accountsOn = false, guestOn = false } = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const errors = [];
  const provider = String(i.provider ?? '').toLowerCase();
  if (!PAY_PROVIDERS[provider]) errors.push('pay_setup.provider must be "mercadopago" or "stripe".');
  const guest = i.guest === true;
  if (guest && !guestOn) errors.push('pay_setup.guest: buying without an account is not available; only signed-in buyers can pay.');
  const table = (schema ?? []).find((t) => t.name === i.table);
  if (!table) errors.push(`pay_setup.table "${String(i.table ?? '').slice(0, 60)}" does not exist in the database. Use the products table listed in DATABASE (create it first with db_change if the prices only live in the HTML).`);
  else if (!PRODUCT_ACCESS.has(table.access)) errors.push(`pay_setup.table "${table.name}" is a "${table.access}" table (visitors' data); products must be in a catalog or private table.`);
  const col = (key, fallback, types, what) => {
    const name = i[key] ?? fallback;
    if (!table) return name;
    const c = table.columns.find((x) => x.name === name);
    if (!c) errors.push(`pay_setup.${key}: column "${String(name).slice(0, 60)}" does not exist in ${table.name}.`);
    else if (!types.has(c.type)) errors.push(`pay_setup.${key}: ${table.name}.${name} is ${c.type}; the ${what} column must be ${[...types].join(' or ')}.`);
    return name;
  };
  const idColumn = col('id_column', 'id', ID_TYPES, 'id');
  const nameColumn = col('name_column', undefined, new Set(['text']), 'name');
  const priceColumn = col('price_column', undefined, PRICE_TYPES, 'price');
  if (!accountsOn && !guest) errors.push('Payments for signed-in buyers need accounts: include "accounts": true in db_change in this same task, or turn accounts on first.');
  if (errors.length) return { errors, config: null };
  return { errors: [], config: { provider, secret: PAY_PROVIDERS[provider], table: table.name, idColumn, nameColumn, priceColumn, guest } };
}

/** SQL de la tabla de pedidos (idempotente, solo agrega). El comprador solo LEE sus pedidos; nadie escribe desde el sitio. */
export const PAY_ORDERS_SQL = `create table if not exists public.${PAY_ORDERS_TABLE} (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  items jsonb not null,
  total numeric(12,2) not null check (total > 0),
  moneda text not null default 'MXN',
  proveedor text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'pagado')),
  referencia text,
  pagado_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.${PAY_ORDERS_TABLE} enable row level security;
drop policy if exists "comprador ve sus pedidos" on public.${PAY_ORDERS_TABLE};
create policy "comprador ve sus pedidos" on public.${PAY_ORDERS_TABLE} for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.${PAY_ORDERS_TABLE} from anon, authenticated;
-- WN3 (invitado): pedido sin cuenta, con correo; la IP solo se guarda como huella (para los topes).
alter table public.${PAY_ORDERS_TABLE} alter column user_id drop not null;
alter table public.${PAY_ORDERS_TABLE} add column if not exists correo text;
alter table public.${PAY_ORDERS_TABLE} add column if not exists ip_hash text;
alter table public.${PAY_ORDERS_TABLE} drop constraint if exists wyrd_pedidos_quien;
alter table public.${PAY_ORDERS_TABLE} add constraint wyrd_pedidos_quien check (user_id is not null or correo is not null);
create index if not exists wyrd_pedidos_ip_idx on public.${PAY_ORDERS_TABLE} (ip_hash, created_at);
comment on table public.${PAY_ORDERS_TABLE} is 'Pedidos de wyrd-pago. El estado solo lo cambia la función de cobro.';`;

// ---- Código de la función (Deno, en el Supabase del sitio) ----
const PROVIDER_CODE = {
  mercadopago: {
    imports: '',
    create: `async function createPayment(secret, order, lines, urls) {
  const res = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: lines.map((l) => ({ id: String(l.id), title: l.name, quantity: l.qty, unit_price: l.cents / 100, currency_id: 'MXN' })),
      external_reference: order.id,
      back_urls: { success: urls.ok, pending: urls.ok, failure: urls.cancel },
      auto_return: 'approved',
    }),
  });
  const pref = await res.json().catch(() => ({}));
  if (!res.ok || !pref.init_point) throw new Error('mercadopago ' + res.status);
  return { url: pref.init_point, ref: String(pref.id ?? '') };
}`,
    paid: `async function isPaid(secret, order, cents) {
  const q = new URLSearchParams({ external_reference: order.id, sort: 'date_created', criteria: 'desc', range: 'date_created', begin_date: 'NOW-30DAYS', end_date: 'NOW' });
  const res = await fetch('https://api.mercadopago.com/v1/payments/search?' + q, { headers: { Authorization: 'Bearer ' + secret } });
  const found = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('mercadopago ' + res.status);
  return (found.results ?? []).some((p: any) => p.status === 'approved' && p.external_reference === order.id &&
    p.currency_id === 'MXN' && Math.round(Number(p.transaction_amount) * 100) === cents);
}`,
  },
  stripe: {
    imports: "import Stripe from 'npm:stripe@17';\n",
    create: `async function createPayment(secret, order, lines, urls) {
  const stripe = new Stripe(secret, { httpClient: Stripe.createFetchHttpClient() });
  const s = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: lines.map((l) => ({ quantity: l.qty, price_data: { currency: 'mxn', unit_amount: l.cents, product_data: { name: l.name } } })),
    success_url: urls.ok,
    cancel_url: urls.cancel,
    client_reference_id: order.id,
    metadata: { order_id: order.id },
  });
  if (!s.url) throw new Error('stripe sin url');
  return { url: s.url, ref: s.id };
}`,
    paid: `async function isPaid(secret, order, cents) {
  if (!order.referencia) return false;
  const stripe = new Stripe(secret, { httpClient: Stripe.createFetchHttpClient() });
  const s = await stripe.checkout.sessions.retrieve(order.referencia);
  return s.payment_status === 'paid' && s.metadata?.order_id === order.id && s.currency === 'mxn' && s.amount_total === cents;
}`,
  },
};

/** index.ts de wyrd-pago para ESTE sitio (la configuración va escrita en el código; no hay secretos en él). */
export function payFunctionCode(config) {
  const p = PROVIDER_CODE[config.provider];
  if (!p) throw new Error('pay: proveedor desconocido');
  const cfg = { provider: config.provider, secret: config.secret, table: config.table, id: config.idColumn, name: config.nameColumn, price: config.priceColumn, guest: Boolean(config.guest), ...(config.notify ? { notify: String(config.notify) } : {}) };
  return `// Generado por Wyrd (${PAY_FN_SLUG}). No lo edites: «pay_setup» lo vuelve a escribir.
// Cobra con la cuenta del dueño del sitio. Precios de la tabla, nunca del navegador; el pedido solo lo cambia esta función.
import { createClient } from 'npm:@supabase/supabase-js@2';
${p.imports}
const CONFIG = ${JSON.stringify(cfg)};
const LIMITS = ${JSON.stringify(PAY_LIMITS)};
const ORDERS = '${PAY_ORDERS_TABLE}';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Solo rutas del mismo sitio: "/", "/carrito.html". Nada de "//otro.com" ni direcciones completas.
const safePath = (v: unknown) => (typeof v === 'string' && /^\\/(?!\\/)[^\\s\\\\]{0,300}$/.test(v) ? v : null);
const withParam = (url: string, k: string, v: string) => url + (url.includes('?') ? '&' : '?') + k + '=' + encodeURIComponent(v);

function parseItems(raw: unknown) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > LIMITS.lines) return null;
  const out = new Map();
  for (const it of raw) {
    const id = it?.id;
    const qty = it?.qty;
    if (!((typeof id === 'string' && id.length > 0 && id.length <= 100) || Number.isSafeInteger(id))) return null;
    if (!Number.isInteger(qty) || qty < 1 || qty > LIMITS.qty) return null;
    const k = String(id);
    if (out.has(k)) return null;
    out.set(k, { id, qty });
  }
  return [...out.values()];
}

const validEmail = (v: unknown) =>
  typeof v === 'string' && v.trim().length <= 254 && /^[^\\s@]{1,64}@[^\\s@]+\\.[^\\s@]{2,}$/.test(v.trim()) ? v.trim().toLowerCase() : null;

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

${p.create}

${p.paid}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' });
  const secret = Deno.env.get('${cfg.secret}');   // nombre literal: así Ajustes → Secretos sabe qué llave pide
  if (!secret) return json(500, { error: 'Falta ' + CONFIG.secret + ': agrégala en Ajustes → Secretos.' });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  // Sin sesión llega la llave pública del sitio: getUser no da usuario. Solo pasa si el dueño eligió «cualquiera puede comprar».
  const { data: caller } = await admin.auth.getUser(token);
  const user = caller?.user ?? null;
  if (!user && !CONFIG.guest) return json(401, { error: 'Inicia sesión para pagar' });

  const body = await req.json().catch(() => ({}));

  if (body.action === 'checkout') {
    const items = parseItems(body.items);
    if (!items) return json(400, { error: 'Carrito inválido' });
    const origin = req.headers.get('origin') ?? '';
    if (!/^https:\\/\\/[^/]+$/.test(origin)) return json(400, { error: 'El pago solo funciona en un sitio con https' });
    let email = null;
    let ipHash = null;
    if (!user) {
      email = validEmail(body.email);
      if (!email) return json(400, { error: 'Escribe un correo válido para tu pedido' });
      // shortcut: la IP sale del primer x-forwarded-for (falsificable); el tope por sitio y día es el que de verdad acota.
      const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'sin-ip';
      ipHash = await sha256(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') + '|' + ip);
      const since = (ms: number) => new Date(Date.now() - ms).toISOString();
      const [byIp, bySite] = await Promise.all([
        admin.from(ORDERS).select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since(3600e3)),
        admin.from(ORDERS).select('id', { count: 'exact', head: true }).is('user_id', null).gte('created_at', since(86400e3)),
      ]);
      if (byIp.error || bySite.error) return json(500, { error: 'No se pudo crear el pedido' });
      if ((byIp.count ?? 0) >= LIMITS.guestPerIpHour || (bySite.count ?? 0) >= LIMITS.guestPerSiteDay) {
        return json(429, { error: 'Demasiados pedidos seguidos. Intenta más tarde.' });
      }
    }
    const okPath = safePath(body.ok) ?? '/';
    const cancelPath = safePath(body.cancel) ?? okPath;

    const { data: rows, error: readError } = await admin.from(CONFIG.table)
      .select([CONFIG.id, CONFIG.name, CONFIG.price].join(', ')).in(CONFIG.id, items.map((i) => i.id));
    if (readError) return json(500, { error: 'No se pudieron leer los productos' });
    const byId = new Map((rows ?? []).map((r: any) => [String(r[CONFIG.id]), r]));
    const lines = [];
    for (const it of items) {
      const r: any = byId.get(String(it.id));
      const price = Number(r?.[CONFIG.price]);
      if (!r || !Number.isFinite(price) || price <= 0) return json(400, { error: 'Algún producto ya no está disponible' });
      lines.push({ id: it.id, name: String(r[CONFIG.name] ?? 'Producto').slice(0, 250), qty: it.qty, cents: Math.round(price * 100) });
    }
    const cents = lines.reduce((s, l) => s + l.cents * l.qty, 0);

    const { data: order, error } = await admin.from(ORDERS)
      .insert({ user_id: user?.id ?? null, correo: email, ip_hash: ipHash, items: lines, total: cents / 100, proveedor: CONFIG.provider })
      .select('id').single();
    if (error || !order) return json(500, { error: 'No se pudo crear el pedido' });
    try {
      const pay = await createPayment(secret, order, lines, {
        ok: withParam(origin + okPath, 'wyrd_pago', order.id),
        cancel: withParam(origin + cancelPath, 'wyrd_pago', order.id),
      });
      await admin.from(ORDERS).update({ referencia: pay.ref }).eq('id', order.id);
      return json(200, { url: pay.url, order_id: order.id });
    } catch (e) {
      console.error('[wyrd-pago] checkout', String(e));
      return json(502, { error: 'No se pudo iniciar el pago. Intenta de nuevo.' });
    }
  }

  if (body.action === 'confirm') {
    if (typeof body.order_id !== 'string') return json(400, { error: 'Falta el pedido' });
    const { data: order } = await admin.from(ORDERS)
      .select('id, user_id, total, estado, referencia').eq('id', body.order_id).maybeSingle();
    // Pedido con cuenta: solo su dueño. Pedido de invitado: basta su id (aleatorio, viaja en el regreso) y solo responde pagado sí/no.
    if (!order || (order.user_id !== null && order.user_id !== user?.id)) return json(404, { error: 'Pedido no encontrado' });
    if (order.estado === 'pagado') return json(200, { paid: true, order_id: order.id });
    try {
      const paid = await isPaid(secret, order, Math.round(Number(order.total) * 100));
      if (paid) {
        const { data: flipped } = await admin.from(ORDERS).update({ estado: 'pagado', pagado_at: new Date().toISOString() })
          .eq('id', order.id).eq('estado', 'pendiente').select('id');
        // WNN2: solo quien lo pasó a pagado avisa a Wyrd (manda el número de pedido; Wyrd lo relee y manda el correo al comprador).
        if (flipped?.length && CONFIG.notify) {
          await fetch(CONFIG.notify, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order_id: order.id }), signal: AbortSignal.timeout(4000) }).catch(() => {});
        }
      }
      return json(200, { paid, order_id: order.id });
    } catch (e) {
      console.error('[wyrd-pago] confirm', String(e));
      return json(502, { error: 'No se pudo consultar el pago' });
    }
  }
  return json(400, { error: 'Acción desconocida' });
});
`;
}

/** Lee la configuración de un index.ts ya generado (o null). */
export function payConfigFromCode(code) {
  const m = /^const CONFIG = (\{.*\});$/m.exec(String(code ?? ''));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

// El modelo copia «when finish is accepted» como «quedan listos al aceptar este cambio», pero el dueño no acepta nada:
// con cobros en el retoque se quitan esas oraciones del resumen (la instrucción sola no bastó, check WN2b 2026-11-25).
const ACCEPT_LINE = /\bal aceptar\b|\bcuando (?:aceptes|se acepte)|\bonce (?:you )?accept|\bwhen (?:you accept|(?:the|this) change is accepted)/i;
export function dropAcceptLine(summary) {
  const kept = summary.split(/(?<=[.!?])\s+/).filter((x) => !ACCEPT_LINE.test(x)).join(' ').trim();
  return kept || summary;
}

/** Texto del sistema para el editor: el estado REAL del cobro y cómo usarlo. */
export function paySystemText(state, { guestOn = false } = {}) {
  const now = state?.config
    ? `Payments are SET UP: provider ${state.config.provider}, products from ${state.config.table} (id ${state.config.id}, name ${state.config.name}, price ${state.config.price}), ${state.config.guest ? 'ANYONE can buy (guests give an email)' : 'only SIGNED-IN buyers can pay'}. The owner's key ${state.config.secret} is ${state.secretSet ? 'SET' : 'MISSING (tell the owner to add it in Ajustes → Secretos; never ask them to paste it in the chat or in code)'}.`
    : 'Payments are NOT set up yet.';
  const who = guestOn
    ? 'Who can buy is the OWNER\'s choice: guest false (default) = only signed-in buyers (needs accounts: include "accounts": true in db_change if accounts are OFF); guest true = anyone, no account, the buyer types an email. Use what the owner asked; if they did not say who can buy, ask them (together with the provider). To change it call pay_setup again with everything.'
    : 'Only signed-in buyers can pay (buying without an account is not available): payments need accounts (include "accounts": true in db_change if accounts are OFF).';
  return `PAYMENTS (card, Mercado Pago or Stripe, with the site owner's own account). ${now}
To set them up or change them call pay_setup { provider: "mercadopago"|"stripe", table, id_column?, name_column, price_column${guestOn ? ', guest?' : ''} } (validated now; live as soon as you call finish — the owner has nothing to accept). It needs a products table (catalog or private) with a text name column and a numeric or integer price column; if the prices only live in the HTML, create that table and load the products with db_change in the SAME task and make the site read them from it. ${who} Ask the owner which provider if they did not say. Payments are live as soon as this task is saved: in the summary say they are ready, never that they "activate when the change is accepted".
You never write payment code, never put keys in the site, never send prices or totals from the browser. In the site call window.wyrdPay.checkout([{ id, qty }], { ok: "/gracias.html", cancel: "/carrito.html"${guestOn ? ', email' : ''} }) (ok/cancel are paths of this site, optional; default the current page).${guestOn ? ' With guest true, when nobody is signed in show an email field in the cart and pass its value as email (a signed-in buyer needs none).' : ''} It sends the buyer to the payment page; it rejects with an Error whose message you show (e.g. "Inicia sesión para pagar"). When the buyer comes back, window.wyrdPay.returned resolves { order_id, paid } (or null if this page is not a return): show "¡Pago recibido!" or "Tu pago no se completó" with the site's own style. Orders are in the table ${PAY_ORDERS_TABLE} (not editable from the chat): a signed-in buyer can read their own with wyrdDb.from('${PAY_ORDERS_TABLE}').select('id, items, total, estado, created_at'); guests cannot list orders. Only the payment function changes estado.`;
}
