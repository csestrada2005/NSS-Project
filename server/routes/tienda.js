// BX3a (2026-12-23, Samuel: B): Wyrd cobra por el sitio con Mercado Pago, SIN base de datos del sitio.
// - Ajustes (dueño o equipo): llave de Mercado Pago (se prueba con /users/me y va CIFRADA), productos que se cobran (id del sitio →
//   SKU de BiuBox → precio) y envío fijo. Los precios salen de aquí, nunca del navegador.
// - Público (la página del sitio, sin sesión, CORS abierto sin cookies): crear el pedido + preferencia de pago; confirmar al regresar;
//   aviso de Mercado Pago. El aviso NO se cree: Wyrd le pregunta a Mercado Pago por ese pago y solo marca «pagado» si está aprobado,
//   es de ese pedido, en MXN y por el total exacto. Así no hace falta otro secreto.
// - Panel del cliente: sus ventas (solo leer).
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeSiteAccess } from '../siteAccess.js';
import { createLimiter } from '../formInbox.js';
import { clientIp } from '../clientIp.js';
import { orderValues } from '../siteMail.js';
import { ORDER_HELP } from '../../src/utils/siteMailTemplate.js';
import { clientsOf } from './biubox.js';
import { LOW_STOCK } from '../shopStock.js';

export const MP_API = 'https://api.mercadopago.com';
// qty: tope por producto si la tienda no eligió otro (Ajustes, 1–maxQty).
export const DELIVERY = ['biubox', 'ninguno'];   // TG2: almacén (BiuBox) o sin envío
export const SHOP_LIMITS = { lines: 30, qty: 50, maxQty: 999, products: 50, perIpHour: 10, perSiteDay: 300, confirmPerIpHour: 120, noticesPerSiteHour: 600 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^(APP_USR|TEST)-[A-Za-z0-9_-]{10,300}$/;
const cents = (n) => Math.round(Number(n) * 100);
const str = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '').slice(0, max + 1);

/** Productos de Ajustes → { errors, catalog }. id = el del carrito del sitio; sku = el de BiuBox; precio en pesos (máx. 2 decimales). */
export function parseCatalog(input) {
  const errors = [];
  if (!Array.isArray(input) || input.length > SHOP_LIMITS.products) return { errors: ['catalog'], catalog: [] };
  const seen = new Set();
  const catalog = input.map((r, i) => {
    const id = str(r?.id, 100);
    const sku = str(r?.sku, 32).toUpperCase();
    const name = str(r?.name, 120);
    const price = Number(r?.price);
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || seen.has(id)) errors.push(`${i}.id`);
    if (!/^[A-Z0-9][A-Z0-9-]{1,31}$/.test(sku)) errors.push(`${i}.sku`);
    if (!name || name.length > 120) errors.push(`${i}.name`);
    if (!Number.isFinite(price) || price <= 0 || price > 1_000_000 || Math.abs(cents(price) - price * 100) > 1e-6) errors.push(`${i}.price`);
    seen.add(id);
    return { id, sku, name, price };
  });
  return { errors, catalog: errors.length ? [] : catalog };
}

/** Datos de envío del comprador (lo que BiuBox exige: nombre, calle, ciudad, estado y CP de 5 dígitos) + teléfono y correo. */
/** TG2: con `address: false` (sin envío) solo nombre, teléfono y correo. */
export function parseBuyer(b, { address = true } = {}) {
  const o = b && typeof b === 'object' ? b : {};
  const buyer = {
    name: str(o.name, 100), street: str(o.street, 150), neighborhood: str(o.neighborhood, 100), city: str(o.city, 80),
    state: str(o.state, 60), postal_code: str(o.postal_code, 5), phone: str(o.phone, 20), email: str(o.email, 254).toLowerCase(),
  };
  const bad = [];
  if (!address) for (const k of ['street', 'neighborhood', 'city', 'state', 'postal_code']) buyer[k] = '';
  for (const [k, max] of [['name', 100], ...(address ? [['street', 150], ['city', 80], ['state', 60]] : [])]) if (buyer[k].length < 2 || buyer[k].length > max) bad.push(k);
  if (buyer.neighborhood.length > 100) bad.push('neighborhood');
  if (address && !/^\d{5}$/.test(buyer.postal_code)) bad.push('postal_code');
  if (!/^\+?[\d ()-]{8,20}$/.test(buyer.phone) || buyer.phone.replace(/\D/g, '').length < 10) bad.push('phone');
  if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(buyer.email) || buyer.email.length > 254) bad.push('email');
  return bad.length ? { bad } : { buyer };
}

/** Carrito [{id, qty}] contra el catálogo de Ajustes → { lines, totalCents } o { error }. El precio NUNCA viene del navegador. */
export function priceCart(raw, catalog, shippingFee, maxQty = SHOP_LIMITS.qty) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > SHOP_LIMITS.lines) return { error: 'Carrito inválido' };
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const seen = new Set();
  const lines = [];
  for (const it of raw) {
    const id = typeof it?.id === 'string' ? it.id : null;
    const qty = it?.qty;
    if (!id || seen.has(id) || !Number.isInteger(qty) || qty < 1) return { error: 'Carrito inválido' };
    if (qty > maxQty) return { error: `Puedes pedir hasta ${maxQty} piezas de cada paquete` };
    const p = byId.get(id);
    if (!p) return { error: 'Algún producto ya no está disponible' };
    seen.add(id);
    lines.push({ id, sku: p.sku, name: p.name, qty, price: p.price });
  }
  const totalCents = lines.reduce((s, l) => s + cents(l.price) * l.qty, 0) + cents(shippingFee);
  return { lines, totalCents };
}

/** ¿Este pago de Mercado Pago paga ESTE pedido? */
export function paysOrder(pay, order) {
  return pay?.status === 'approved' && String(pay.external_reference ?? '') === order.id && pay.currency_id === 'MXN'
    && cents(pay.transaction_amount) === cents(order.total);
}

const safePath = (v) => (typeof v === 'string' && /^\/(?!\/)[^\s\\]{0,300}$/.test(v) ? v : null);
const withParam = (url, k, v) => url + (url.includes('?') ? '&' : '?') + k + '=' + encodeURIComponent(v);

function makeMp(fetchImpl, logSitio) {
  return async function mp(token, method, path, body) {
    try {
      const res = await fetchImpl(`${MP_API}${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch (e) {
      logSitio('[tienda] Mercado Pago sin respuesta:', e?.name ?? 'error');
      return { status: 0, body: null };
    }
  };
}

export const STRIPE_API = 'https://api.stripe.com';
const STRIPE_KEY_RE = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,250}$/;

/** TG1: Stripe recibe formularios con corchetes (line_items[0][quantity]=2). */
export function stripeForm(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') stripeForm(v, key, out); else out.append(key, String(v));
  }
  return out;
}

function makeStripe(fetchImpl, logSitio) {
  return async function stripe(key, method, path, body, idem) {
    try {
      const res = await fetchImpl(`${STRIPE_API}${path}`, {
        method, signal: AbortSignal.timeout(20_000), body: body ? stripeForm(body).toString() : undefined,
        headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(idem ? { 'Idempotency-Key': idem } : {}) },
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch (e) {
      logSitio('[tienda] Stripe sin respuesta:', e?.name ?? 'error');
      return { status: 0, body: null };
    }
  };
}

/** Pagado de verdad: la sesión de Stripe de ESTE pedido, en pesos y por el total exacto. */
export function paysStripe(session, order) {
  return session?.payment_status === 'paid' && String(session.client_reference_id ?? '') === order.id && session.currency === 'mxn'
    && Number(session.amount_total) === cents(order.total);
}

/** Pasa el pedido a «pagado» una sola vez (solo si sigue pendiente). Devuelve true si este llamado lo cambió. */
// Devuelve el pedido solo a quien lo pasó de pendiente a pagado (el regreso y el aviso pueden llegar juntos: avisos una sola vez).
async function markPaid(db, order, pay, now) {
  const { data } = await db.from('forge_shop_orders').update({ status: 'pagado', paid_at: new Date(now()).toISOString(), mp_payment_id: String(pay.id ?? '') || null })
    .eq('id', order.id).eq('status', 'pendiente').select('id, project_id, number, items, shipping, total, buyer, paid_at, delivery');
  return data?.[0] ?? null;
}

/** BX3c: al pagarse un pedido, correo «pedido pagado» al comprador (plantilla de Ajustes → Correos) y aviso en la campana del cliente. */
export function makeShopPaid({ db, siteMail, siteGoogleFor = async () => ({ ok: false }), logSitio = () => {} }) {
  return async (order) => {
    const pid = order.project_id;
    const items = Array.isArray(order.items) ? order.items : [];
    const lines = [...items.map((l) => ({ qty: l.qty, name: l.name, cents: Math.round(Number(l.price) * Number(l.qty) * 100) })),
      ...(Number(order.shipping) > 0 ? [{ qty: 1, name: 'Envío', cents: Math.round(Number(order.shipping) * 100) }] : [])];
    const values = { ...orderValues({ id: order.number, total: order.total, moneda: 'MXN', items: lines, pagado_at: order.paid_at }), pedido: order.number };
    try {
      const [{ data: project }, { data: dest }, g, { data: track }] = await Promise.all([
        db.from('forge_projects').select('name').eq('id', pid).maybeSingle(),
        db.from('forge_form_destinations').select('email').eq('project_id', pid).maybeSingle(),
        siteGoogleFor(pid).catch(() => ({ ok: false })),
        order.id ? db.from('forge_shop_orders').select('tracking_url').eq('id', order.id).maybeSingle() : { data: null },   // RT1: lo deja el almacén
      ]);
      const replyTo = dest?.email ?? (g?.ok ? g.ownerEmail : null);
      // Desde su Gmail la respuesta ya le llega al dueño; por Resend, solo si hay a dónde responder.
      const r = await siteMail.send({ projectId: pid, event: 'order_paid', to: order.buyer?.email, google: g, replyTo,
        link: track?.tracking_url ? { url: track.tracking_url, label: 'Sigue tu pedido aquí' } : null,
        values: { ...values, nombre: order.buyer?.name ?? '', negocio: project?.name, ayuda: replyTo || g?.ok ? ORDER_HELP : '' } });
      if (!r?.sent) logSitio(`[tienda] ${pid} · correo de ${order.number} no salió: ${r?.reason ?? '?'}`);
    } catch (e) { logSitio(`[tienda] ${pid} · correo de ${order.number} falló: ${e?.message ?? e}`); }
    try {
      const users = await clientsOf(db, pid);
      const body = `${values.total} · ${items.map((l) => `${l.qty} × ${l.name}`).join(', ')}`.slice(0, 300);
      if (users.length) await db.from('notifications').insert(users.map((user_id) => ({ user_id, type: 'shop', title: `Nueva venta: ${order.number}`, body, payload: { open: '/portal', order: order.number }, read: false })));
    } catch (e) { logSitio(`[tienda] ${pid} · aviso de venta falló: ${e?.message ?? e}`); }
  };
}

/** Rutas PÚBLICAS: van ANTES de requireAuth (las llama la página del sitio o Mercado Pago, sin sesión). */
export function registerTiendaPublica(app, deps) {
  const { supabaseAdmin: db, decryptAES256, logSitio = () => {}, fetchImpl = fetch, now = () => Date.now(), appUrl = () => 'https://nebustudio.app',
    ipPepper = '', limits = SHOP_LIMITS, siteOrigins = async () => [], onPaid = async () => {}, stockFor = async () => null } = deps;
  const stockIp = createLimiter(600);
  const shortWarn = createLimiter(1, 3_600_000);   // aviso «alguien intentó comprar…»: uno por producto por hora
  const paid = (order) => { if (order) onPaid(order).catch((e) => logSitio(`[tienda] aviso de pago falló: ${e?.message ?? e}`)); };
  const mp = makeMp(fetchImpl, logSitio);
  const stripe = makeStripe(fetchImpl, logSitio);
  const ipLimit = createLimiter(limits.perIpHour);
  const siteLimit = createLimiter(limits.perSiteDay, 86_400_000);
  const confirmLimit = createLimiter(limits.confirmPerIpHour);
  const noticeLimit = createLimiter(limits.noticesPerSiteHour);
  const cors = (res) => res.set('Access-Control-Allow-Origin', '*');
  // BX5: el script general que los sitios cargan para mostrar «Agotado» / «Quedan pocas» (server/wyrdTienda.client.js).
  const clientJs = readFileSync(new URL('../wyrdTienda.client.js', import.meta.url), 'utf8');
  app.get('/api/public/shop/tienda.js', (req, res) => {
    res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*' }).send(clientJs);
  });

  // BX5: piezas disponibles por producto (solo números del catálogo; nada más de BiuBox). tracked=false → sin BiuBox o no contestó.
  app.get('/api/public/shop/:projectId/stock', async (req, res) => {
    cors(res);
    const { projectId } = req.params;
    if (!UUID.test(projectId)) return res.status(404).json({ error: 'Tienda no encontrada' });
    if (!stockIp(clientIp(req))) return res.status(429).json({ error: 'Intenta en un momento' });
    const s = await settingsFor(projectId);
    if (s.error) return res.status(500).json({ error: 'No se pudo leer la tienda' });
    if (!s.token || !s.catalog.length) return res.json({ enabled: false, tracked: false, low: LOW_STOCK, stock: {} });
    const stock = s.delivery === 'biubox' ? await stockFor(projectId, s.catalog).catch(() => null) : null;
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ enabled: true, tracked: Boolean(stock), low: LOW_STOCK, stock: stock ?? {}, delivery: s.delivery });
  });

  app.options('/api/public/shop/:projectId/:action', (req, res) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }).sendStatus(204);
  });

  async function settingsFor(projectId) {
    const { data, error } = await db.from('forge_shop_settings').select('provider, delivery, mp_token_enc, stripe_key_enc, catalog, shipping_fee, max_qty').eq('project_id', projectId).maybeSingle();
    if (error) return { error };
    const open = (enc) => { try { return enc ? decryptAES256(enc) : null; } catch { return null; } };
    // TG1: token = la llave con la que cobra HOY; los pedidos viejos se revisan con la llave de con lo que se cobraron.
    const provider = data?.provider === 'stripe' ? 'stripe' : 'mercadopago';
    const mpToken = open(data?.mp_token_enc);
    const stripeKey = open(data?.stripe_key_enc);
    const delivery = data?.delivery === 'ninguno' ? 'ninguno' : 'biubox';
    return { provider, delivery, mpToken, stripeKey, token: provider === 'stripe' ? stripeKey : mpToken, catalog: Array.isArray(data?.catalog) ? data.catalog : [],
      shippingFee: delivery === 'ninguno' ? 0 : Number(data?.shipping_fee ?? 0), maxQty: Number(data?.max_qty) || SHOP_LIMITS.qty };
  }

  app.post('/api/public/shop/:projectId/checkout', async (req, res) => {
    cors(res);
    const { projectId } = req.params;
    if (!UUID.test(projectId)) return res.status(404).json({ error: 'Tienda no encontrada' });
    if (!db) return res.status(503).json({ error: 'No se pudo crear el pedido' });
    const s = await settingsFor(projectId);
    if (s.error) return res.status(500).json({ error: 'No se pudo crear el pedido' });
    if (!s.token || !s.catalog.length) return res.status(404).json({ error: 'Esta tienda aún no recibe pagos' });
    // A dónde regresa el comprador lo decide Wyrd (dominio publicado o vista previa), no el navegador: la vista previa
    // manda «Origin: null» (no-referrer) y así otra página tampoco puede usar esta tienda para llevarse al comprador.
    let sites = [];
    try { sites = (await siteOrigins(projectId)).filter((o) => /^https:\/\/[^/\s]+$/.test(o)); } catch { sites = []; }
    if (!sites.length) return res.status(404).json({ error: 'Esta tienda aún no tiene dirección' });
    const origin = sites.includes(req.get('origin')) ? req.get('origin') : sites[0];
    const cart = priceCart(req.body?.items, s.catalog, s.shippingFee, s.maxQty);
    if (cart.error) return res.status(400).json({ error: cart.error });
    const who = parseBuyer(req.body?.buyer, { address: s.delivery !== 'ninguno' });
    if (who.bad) return res.status(400).json({ error: 'Revisa tus datos de envío', fields: who.bad });
    const ip = clientIp(req);
    if (!ipLimit(`${projectId}|${ip}`) || !siteLimit(projectId)) return res.status(429).json({ error: 'Demasiados pedidos seguidos. Intenta más tarde.' });
    // BX5: antes de cobrar, ¿hay piezas? Sin BiuBox o si no contesta, la venta pasa (Samuel eligió A).
    const stock = s.delivery === 'biubox' ? await stockFor(projectId, s.catalog).catch(() => null) : null;   // sin almacén no hay inventario que revisar
    const short = stock && cart.lines.find((l) => l.qty > (stock[l.id] ?? 0));
    if (short) {
      const left = stock[short.id] ?? 0;
      if (shortWarn(`${projectId}|${short.id}`)) {
        clientsOf(db, projectId).then((users) => users.length && db.from('notifications').insert(users.map((user_id) => ({ user_id, type: 'shop',
          title: `Alguien intentó comprar ${short.qty} ${short.name}`.slice(0, 200), body: (left ? `Solo hay ${left} en el almacén.` : 'Está agotado en el almacén.') + ' No se cobró nada.',
          payload: { open: '/portal', product: short.id }, read: false }))))
          .catch((e) => logSitio(`[existencias] ${projectId} · aviso falló: ${e?.message ?? e}`));
      }
      return res.status(409).json({ error: left ? `Solo quedan ${left} de ${short.name}` : `${short.name} está agotado`, stock });
    }
    // shortcut: los topes viven en memoria (se reinician con Render); si hay abuso, contarlos en la base como wyrd-pago.
    const okPath = safePath(req.body?.ok) ?? '/';
    const cancelPath = safePath(req.body?.cancel) ?? okPath;
    const ipHash = createHash('sha256').update(`${ipPepper}|${ip}`).digest('hex');
    const id = randomUUID();
    const order = {
      id, project_id: projectId, number: `W-${id.replace(/-/g, '').slice(0, 10).toUpperCase()}`, items: cart.lines,
      shipping: Number(s.shippingFee.toFixed(2)), total: cart.totalCents / 100, currency: 'MXN', buyer: who.buyer, status: 'pendiente', ip_hash: ipHash, pay_provider: s.provider, delivery: s.delivery,
    };
    const { error } = await db.from('forge_shop_orders').insert(order);
    if (error) { logSitio('[tienda] pedido no guardado:', error.message); return res.status(500).json({ error: 'No se pudo crear el pedido' }); }
    const back = (path) => withParam(origin + path, 'wyrd_pedido', id);
    if (s.provider === 'stripe') {
      const line = (name, price, qty) => ({ price_data: { currency: 'mxn', unit_amount: cents(price), product_data: { name } }, quantity: qty });
      const ses = await stripe(s.token, 'POST', '/v1/checkout/sessions', {
        mode: 'payment', client_reference_id: id, customer_email: who.buyer.email, metadata: { wyrd_order: id, wyrd_number: order.number },
        line_items: [...cart.lines.map((l) => line(l.name, l.price, l.qty)), ...(order.shipping > 0 ? [line('Envío', order.shipping, 1)] : [])],
        success_url: back(okPath), cancel_url: back(cancelPath),
      }, `wyrd-${id}`);
      if (ses.status !== 200 || typeof ses.body?.url !== 'string' || typeof ses.body?.id !== 'string') {
        logSitio(`[tienda] ${projectId} sesión de Stripe ${ses.status}`);
        return res.status(502).json({ error: 'No se pudo iniciar el pago. Intenta de nuevo.' });
      }
      await db.from('forge_shop_orders').update({ stripe_session_id: ses.body.id.slice(0, 200) }).eq('id', id);
      return res.json({ url: ses.body.url, order_id: id, number: order.number });
    }
    const pref = await mp(s.token, 'POST', '/checkout/preferences', {
      items: [
        ...cart.lines.map((l) => ({ id: l.sku, title: l.name, quantity: l.qty, unit_price: l.price, currency_id: 'MXN' })),
        ...(order.shipping > 0 ? [{ id: 'envio', title: 'Envío', quantity: 1, unit_price: order.shipping, currency_id: 'MXN' }] : []),
      ],
      payer: { name: who.buyer.name, email: who.buyer.email },
      external_reference: id,
      notification_url: `${appUrl().replace(/\/$/, '')}/api/public/shop/${projectId}/mp`,
      back_urls: { success: back(okPath), failure: back(cancelPath), pending: back(okPath) },
      auto_return: 'approved',
    });
    // Llave de «Credenciales de prueba» (TEST-…) → página de pruebas de Mercado Pago; con la normal sale «una de las partes es de prueba».
    const payUrl = s.token.startsWith('TEST-') ? pref.body?.sandbox_init_point : pref.body?.init_point;
    if (pref.status < 200 || pref.status >= 300 || typeof payUrl !== 'string') {
      logSitio(`[tienda] ${projectId} preferencia ${pref.status}`);
      return res.status(502).json({ error: 'No se pudo iniciar el pago. Intenta de nuevo.' });
    }
    await db.from('forge_shop_orders').update({ mp_preference_id: String(pref.body.id ?? '') || null }).eq('id', id);
    res.json({ url: payUrl, order_id: id, number: order.number });
  });

  // Al regresar de Mercado Pago: ¿quedó pagado? Basta el id del pedido (aleatorio, viaja en el regreso) y solo responde sí/no.
  app.post('/api/public/shop/:projectId/confirm', async (req, res) => {
    cors(res);
    const { projectId } = req.params;
    const orderId = req.body?.order_id;
    if (!UUID.test(projectId) || typeof orderId !== 'string' || !UUID.test(orderId)) return res.status(404).json({ error: 'Pedido no encontrado' });
    if (!confirmLimit(clientIp(req))) return res.status(429).json({ error: 'Intenta en un momento' });
    const { data: order, error } = await db.from('forge_shop_orders').select('id, number, total, status, pay_provider, stripe_session_id').eq('id', orderId).eq('project_id', projectId).maybeSingle();
    if (error) return res.status(500).json({ error: 'No se pudo consultar el pago' });
    if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
    if (order.status === 'pagado') return res.json({ paid: true, number: order.number });
    const s = await settingsFor(projectId);
    if (order.pay_provider === 'stripe') {
      if (!s.stripeKey || !order.stripe_session_id) return res.json({ paid: false, number: order.number });
      const r = await stripe(s.stripeKey, 'GET', `/v1/checkout/sessions/${encodeURIComponent(order.stripe_session_id)}`);
      if (r.status !== 200) return res.status(502).json({ error: 'No se pudo consultar el pago' });
      const ok = paysStripe(r.body, order);
      if (ok) paid(await markPaid(db, order, { id: '' }, now));
      return res.json({ paid: ok, number: order.number });
    }
    if (!s.mpToken) return res.json({ paid: false, number: order.number });
    const q = new URLSearchParams({ external_reference: order.id, sort: 'date_created', criteria: 'desc' });
    const r = await mp(s.mpToken, 'GET', `/v1/payments/search?${q}`);
    if (r.status !== 200) return res.status(502).json({ error: 'No se pudo consultar el pago' });
    const pay = (r.body?.results ?? []).find((p) => paysOrder(p, order));
    if (pay) paid(await markPaid(db, order, pay, now));
    res.json({ paid: Boolean(pay), number: order.number });
  });

  // Aviso de Mercado Pago (notification_url de la preferencia). Solo dispara una consulta a Mercado Pago; nunca se cree lo que trae.
  // Siempre 200 si se pudo revisar (o no hay nada que revisar), para que no reintente en vano; 500 solo si falló la base (que reintente).
  app.post('/api/public/shop/:projectId/mp', async (req, res) => {
    const { projectId } = req.params;
    if (!UUID.test(projectId)) return res.status(200).end();
    const kind = req.body?.type ?? req.query.type ?? req.query.topic;
    const payId = String(req.body?.data?.id ?? req.query['data.id'] ?? (req.query.topic === 'payment' ? req.query.id : '') ?? '');
    if (kind !== 'payment' || !/^\d{1,20}$/.test(payId)) return res.status(200).end();
    if (!noticeLimit(projectId)) return res.status(429).end();
    const s = await settingsFor(projectId);
    if (s.error) return res.status(500).end();
    if (!s.mpToken) return res.status(200).end();
    const r = await mp(s.mpToken, 'GET', `/v1/payments/${payId}`);
    if (r.status === 404) return res.status(200).end();
    if (r.status !== 200) return res.status(500).end();   // Mercado Pago no contestó: que reintente
    const ref = String(r.body?.external_reference ?? '');
    if (!UUID.test(ref)) return res.status(200).end();
    const { data: order, error } = await db.from('forge_shop_orders').select('id, total, status').eq('id', ref).eq('project_id', projectId).maybeSingle();
    if (error) return res.status(500).end();
    if (order && order.status === 'pendiente' && paysOrder(r.body, order)) paid(await markPaid(db, order, r.body, now));
    res.status(200).end();
  });

  // TG1: Stripe no avisa solo (haría falta configurar un webhook): cada 5 minutos se preguntan los pedidos de Stripe sin pagar de las últimas 24 h.
  // shortcut: 50 por vuelta; si una tienda vende más de eso cada 5 minutos, agregar el webhook de Stripe.
  async function sweepStripe() {
    const { data: rows, error } = await db.from('forge_shop_orders').select('id, project_id, number, total, status, stripe_session_id')
      .eq('status', 'pendiente').eq('pay_provider', 'stripe').gte('created_at', new Date(now() - 86_400_000).toISOString()).limit(50);
    if (error) { logSitio('[tienda] revisión de Stripe falló:', error.message); return; }
    const keys = new Map();
    for (const o of rows ?? []) {
      if (!o.stripe_session_id) continue;
      if (!keys.has(o.project_id)) keys.set(o.project_id, (await settingsFor(o.project_id)).stripeKey ?? null);
      const key = keys.get(o.project_id);
      if (!key) continue;
      const r = await stripe(key, 'GET', `/v1/checkout/sessions/${encodeURIComponent(o.stripe_session_id)}`);
      if (r.status === 200 && paysStripe(r.body, o)) paid(await markPaid(db, o, { id: '' }, now));
    }
  }
  return { sweepStripe };
}

/** Rutas con sesión: Ajustes (dueño o equipo) y las ventas en el panel del cliente. */
export function registerTienda(app, deps) {
  const { supabaseAdmin: db, encryptAES256, logSitio = () => {}, fetchImpl = fetch, now = () => Date.now(), appUrl = () => 'https://nebustudio.app', fulfill = null } = deps;
  const { projectFor, clientSiteFor } = makeSiteAccess(db);
  const mp = makeMp(fetchImpl, logSitio);
  const stripe = makeStripe(fetchImpl, logSitio);

  const read = (projectId) => db.from('forge_shop_settings').select('provider, delivery, mp_token_enc, mp_user_id, mp_nickname, stripe_key_enc, stripe_account, catalog, shipping_fee, max_qty').eq('project_id', projectId).maybeSingle();
  const view = (s, projectId) => ({
    connected: Boolean(s?.mp_token_enc), nickname: s?.mp_nickname ?? null, userId: s?.mp_user_id ?? null,
    provider: s?.provider === 'stripe' ? 'stripe' : 'mercadopago', delivery: s?.delivery === 'ninguno' ? 'ninguno' : 'biubox', stripeConnected: Boolean(s?.stripe_key_enc), stripeAccount: s?.stripe_account ?? null,
    catalog: Array.isArray(s?.catalog) ? s.catalog : [], shippingFee: Number(s?.shipping_fee ?? 0), maxQty: Number(s?.max_qty) || SHOP_LIMITS.qty,
    checkoutUrl: `${appUrl().replace(/\/$/, '')}/api/public/shop/${projectId}/checkout`,
  });
  const send = async (res, projectId) => {
    const [{ data, error }, { data: rej }] = await Promise.all([read(projectId),
      // BX3b: pagados que el almacén no aceptó (para «Reenviar al almacén»)
      db.from('forge_shop_orders').select('id, number, fulfillment_error').eq('project_id', projectId).eq('fulfillment_status', 'rechazado').order('created_at', { ascending: false }).limit(20)]);
    if (error) return res.status(500).json({ error: 'Could not read shop' });
    res.json({ ...view(data, projectId), rejected: (rej ?? []).map((o) => ({ id: o.id, number: o.number, error: o.fulfillment_error })) });
  };

  app.get('/api/projects/:projectId/shop', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    await send(res, p.id);
  });

  app.put('/api/projects/:projectId/shop', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { errors, catalog } = parseCatalog(req.body?.catalog);
    const fee = Number(req.body?.shippingFee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 100_000 || Math.abs(cents(fee) - fee * 100) > 1e-6) errors.push('shippingFee');
    const maxQty = req.body?.maxQty ?? SHOP_LIMITS.qty;
    if (!Number.isInteger(maxQty) || maxQty < 1 || maxQty > SHOP_LIMITS.maxQty) errors.push('maxQty');
    const delivery = req.body?.delivery ?? 'biubox';
    if (!DELIVERY.includes(delivery)) errors.push('delivery');
    if (errors.length) return res.status(400).json({ error: 'invalid', fields: errors });
    const { error } = await db.from('forge_shop_settings').upsert({ project_id: p.id, catalog, shipping_fee: fee, max_qty: maxQty, delivery, updated_by: req.userId, updated_at: new Date(now()).toISOString() }, { onConflict: 'project_id' });
    if (error) { logSitio('[tienda] ajustes no guardados:', error.message); return res.status(500).json({ error: 'Could not save shop' }); }
    await send(res, p.id);
  });

  app.put('/api/projects/:projectId/shop/token', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!TOKEN_RE.test(token)) return res.status(400).json({ error: 'token_invalid' });
    const r = await mp(token, 'GET', '/users/me');
    if (r.status === 401 || r.status === 403) return res.status(400).json({ error: 'token_invalid' });
    if (r.status !== 200 || !r.body?.id) return res.status(502).json({ error: 'unreachable' });
    if (r.body.site_id && r.body.site_id !== 'MLM') return res.status(400).json({ error: 'not_mexico' });   // cobramos en MXN
    const { error } = await db.from('forge_shop_settings').upsert({
      project_id: p.id, provider: 'mercadopago', mp_token_enc: encryptAES256(token), mp_user_id: String(r.body.id).slice(0, 40), mp_nickname: String(r.body.nickname ?? '').slice(0, 120) || null,
      updated_by: req.userId, updated_at: new Date(now()).toISOString(),
    }, { onConflict: 'project_id' });
    if (error) { logSitio('[tienda] llave no guardada:', error.message); return res.status(500).json({ error: 'Could not save token' }); }
    await send(res, p.id);
  });

  app.delete('/api/projects/:projectId/shop/token', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { data: cur } = await read(p.id);
    // Si también hay Stripe, la tienda sigue cobrando con Stripe en vez de quedarse sin cobro.
    const { error } = await db.from('forge_shop_settings').update({ mp_token_enc: null, mp_user_id: null, mp_nickname: null, ...(cur?.stripe_key_enc ? { provider: 'stripe' } : {}) }).eq('project_id', p.id);
    if (error) return res.status(500).json({ error: 'Could not delete token' });
    await send(res, p.id);
  });

  // TG1: llave secreta de Stripe (sk_… o rk_…). Se prueba con /v1/account y se guarda cifrada; al conectarla, la tienda cobra con Stripe.
  app.put('/api/projects/:projectId/shop/stripe', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (!STRIPE_KEY_RE.test(key)) return res.status(400).json({ error: 'token_invalid' });
    const r = await stripe(key, 'GET', '/v1/account');
    if (r.status === 401 || r.status === 403) return res.status(400).json({ error: 'token_invalid' });
    if (r.status !== 200 || !r.body?.id) return res.status(502).json({ error: 'unreachable' });
    const name = r.body.business_profile?.name || r.body.settings?.dashboard?.display_name || r.body.id;
    const { error } = await db.from('forge_shop_settings').upsert({
      project_id: p.id, provider: 'stripe', stripe_key_enc: encryptAES256(key), stripe_account: String(name).slice(0, 120),
      updated_by: req.userId, updated_at: new Date(now()).toISOString(),
    }, { onConflict: 'project_id' });
    if (error) { logSitio('[tienda] llave de Stripe no guardada:', error.message); return res.status(500).json({ error: 'Could not save token' }); }
    await send(res, p.id);
  });

  app.delete('/api/projects/:projectId/shop/stripe', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { error } = await db.from('forge_shop_settings').update({ stripe_key_enc: null, stripe_account: null, provider: 'mercadopago' }).eq('project_id', p.id);
    if (error) return res.status(500).json({ error: 'Could not delete token' });
    await send(res, p.id);
  });

  // Con las dos llaves puestas, el dueño elige con cuál cobra.
  app.put('/api/projects/:projectId/shop/provider', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const provider = req.body?.provider;
    if (provider !== 'mercadopago' && provider !== 'stripe') return res.status(400).json({ error: 'invalid' });
    const { data: cur, error: rErr } = await read(p.id);
    if (rErr) return res.status(500).json({ error: 'Could not read shop' });
    if (!(provider === 'stripe' ? cur?.stripe_key_enc : cur?.mp_token_enc)) return res.status(400).json({ error: 'not_connected' });
    const { error } = await db.from('forge_shop_settings').update({ provider }).eq('project_id', p.id);
    if (error) return res.status(500).json({ error: 'Could not save shop' });
    await send(res, p.id);
  });

  app.post('/api/projects/:projectId/shop/orders/:orderId/fulfill', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    if (!fulfill || !UUID.test(req.params.orderId)) return res.status(404).json({ error: 'Pedido no encontrado' });
    const r = await fulfill.retry(p.id, req.params.orderId).catch((e) => { logSitio('[almacen] reenvío falló:', e?.message ?? e); return undefined; });
    if (r === undefined) return res.status(500).json({ error: 'Could not retry' });
    if (r === null) return res.status(404).json({ error: 'Pedido no encontrado' });
    await send(res, p.id);
  });

  // Panel del cliente: sus últimas 50 ventas. Del comprador solo nombre y ciudad (la dirección completa la usa el almacén).
  app.get('/api/client/groups/:groupId/shop/orders', async (req, res) => {
    const site = await clientSiteFor(req, res);
    if (!site) return;
    if (!site.p) return res.json({ enabled: false, orders: [] });
    const [{ data: s }, { data: rows, error }] = await Promise.all([
      db.from('forge_shop_settings').select('mp_token_enc, stripe_key_enc').eq('project_id', site.p.id).maybeSingle(),
      db.from('forge_shop_orders').select('number, created_at, status, total, shipping, items, buyer, fulfillment_status, fulfillment_error, canceled_at, delivery, tracking_url').eq('project_id', site.p.id).order('created_at', { ascending: false }).limit(50),
    ]);
    if (error) return res.status(500).json({ error: 'Could not read orders' });
    const orders = (rows ?? []).map((o) => ({
      number: o.number, createdAt: o.created_at, status: o.status, total: Number(o.total), shipping: Number(o.shipping),
      items: (o.items ?? []).map((l) => ({ name: l.name, qty: l.qty })), buyer: { name: o.buyer?.name ?? null, city: o.buyer?.city ?? null, state: o.buyer?.state ?? null },
      delivery: o.delivery ?? null,
      tracking: o.tracking_url ?? null,
      warehouse: o.canceled_at ? { status: 'cancelado', error: null } : o.fulfillment_status ? { status: o.fulfillment_status, error: o.fulfillment_error ?? null } : null,
    }));
    res.json({ enabled: Boolean(s?.mp_token_enc || s?.stripe_key_enc) || orders.length > 0, orders });
  });
}
