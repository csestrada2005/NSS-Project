import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { fakeDb } from './fakeDb.js';
import { makeShopPaid, registerTienda, registerTiendaPublica, parseCatalog, parseBuyer, priceCart, paysOrder, SHOP_LIMITS } from './routes/tienda.js';

// BX3a: lo que importa es que el precio SIEMPRE salga de Ajustes, que «pagado» solo lo ponga una respuesta de Mercado Pago
// (aprobado, de ese pedido, MXN, total exacto), que la llave nunca salga y que solo el dueño/equipo configure y solo el cliente vea.
const P = '11111111-2222-3333-4444-555555555555';
const P2 = '22222222-2222-3333-4444-555555555555';
const G = 'aaaaaaaa-2222-3333-4444-555555555555';
const TOKEN = 'TEST-1234567890-abcdef-prueba';
const NOW = Date.parse('2026-12-23T18:00:00Z');
const CATALOG = [
  { id: 'gummy-pack', sku: 'SPT-PACK-001', name: 'Gummy Pack', price: 720 },
  { id: 'fruits-gummy-pack', sku: 'SPT-PACK-003', name: 'Fruits & Gummy Pack', price: 1120 },
];
const BUYER = { name: 'Ana López', street: 'Av. Reforma 123', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postal_code: '06600', phone: '55 1234 5678', email: 'Ana@Example.com' };
const enc = (s) => `enc:${Buffer.from(s).toString('base64')}`;
const dec = (s) => { if (!s.startsWith('enc:')) throw new Error('bad'); return Buffer.from(s.slice(4), 'base64').toString(); };

function world({ shop = { mp_token_enc: enc(TOKEN), catalog: CATALOG, shipping_fee: 150 }, mp = {}, limits } = {}) {
  const db = fakeDb({
    forge_projects: [{ id: P, user_id: 'owner', kind: 'static' }, { id: P2, user_id: 'owner', kind: 'static' }],
    profiles: [{ id: 'dev1', role: 'dev' }, { id: 'cli', role: 'cliente' }, { id: 'owner', role: 'cliente' }],
    crm_groups: [{ id: G, kind: 'project', deal_id: 'd1' }],
    deals: [{ id: 'd1', client_profile_id: 'cli' }],
    crm_deal_partners: [],
    crm_project_links: [{ group_id: G, forge_project_id: P }],
    crm_client_previews: [],
    forge_shop_settings: shop ? [{ project_id: P, ...shop }] : [],
    forge_shop_orders: [],
  });
  const calls = [];
  const payments = new Map();   // id → pago de Mercado Pago
  const sessions = new Map();   // id → sesión de Stripe
  const handlers = {
    'GET /users/me': () => ({ status: 200, body: { id: 987654, nickname: 'SPICY_TEST', site_id: 'MLM' } }),
    'POST /checkout/preferences': () => ({ status: 201, body: { id: 'pref-1', init_point: 'https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=pref-1', sandbox_init_point: 'https://sandbox.mercadopago.com.mx/checkout/v1/redirect?pref_id=pref-1' } }),
    'GET /v1/payments/search': (u) => ({ status: 200, body: { results: [...payments.values()].filter((p) => p.external_reference === u.searchParams.get('external_reference')) } }),
    'GET /v1/payments/:id': (u) => { const p = payments.get(u.pathname.split('/').pop()); return p ? { status: 200, body: p } : { status: 404, body: { message: 'not found' } }; },
    // TG1: Stripe (formas de su documentación: Account y Checkout Session)
    'GET /v1/account': () => ({ status: 200, body: { id: 'acct_1Spicy', business_profile: { name: 'S-PI-C Spicy' } } }),
    'POST /v1/checkout/sessions': (_u, b) => { const id = 'cs_test_' + b.client_reference_id.slice(0, 8); sessions.set(id, { id, payment_status: 'unpaid', client_reference_id: b.client_reference_id, currency: 'mxn', amount_total: 0 }); return { status: 200, body: { id, url: 'https://checkout.stripe.com/c/pay/' + id } }; },
    'GET /v1/checkout/sessions/:id': (u) => { const x = sessions.get(decodeURIComponent(u.pathname.split('/').pop())); return x ? { status: 200, body: x } : { status: 404, body: {} }; },
    ...mp,
  };
  const fetchImpl = async (url, opts) => {
    const u = new URL(url);
    const form = String(opts.headers['Content-Type'] ?? '').includes('form');   // Stripe recibe formularios
    const body = opts.body ? (form ? Object.fromEntries(new URLSearchParams(opts.body)) : JSON.parse(opts.body)) : null;
    calls.push({ method: opts.method, path: u.pathname, url: u, body, auth: opts.headers.Authorization, idem: opts.headers['Idempotency-Key'] });
    const key = `${opts.method} ${u.pathname}`;
    const h = handlers[key] ?? (/^\/v1\/payments\/\d+$/.test(u.pathname) && opts.method === 'GET' ? handlers['GET /v1/payments/:id']
      : /^\/v1\/checkout\/sessions\/[^/]+$/.test(u.pathname) && opts.method === 'GET' ? handlers['GET /v1/checkout/sessions/:id'] : null);
    if (!h) throw new Error('sin ruta: ' + key);
    const r = await h(u, body);
    if (r.throws) throw new Error('ECONNRESET');
    return { status: r.status, json: async () => r.body };
  };
  const logs = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  const common = { supabaseAdmin: db, decryptAES256: dec, encryptAES256: enc, fetchImpl, now: () => NOW, logSitio: (...a) => logs.push(a.join(' ')) };
  const pub = registerTiendaPublica(app, { ...common, stockFor: async () => (globalThis.__stock === undefined ? null : globalThis.__stock), onPaid: async (o) => globalThis.__shopPaid?.(o), ipPepper: 'pimienta', siteOrigins: async (pid) => (pid === P ? ['https://spic.mx', 'https://tbhyep.preview.nebustudio.app'] : []), ...(limits ? { limits } : {}) });
  registerTienda(app, { ...common, fulfill: { retry: async (p, o) => (globalThis.__retry ? globalThis.__retry(p, o) : null) } });
  const server = http.createServer(app).listen(0);
  const call = (method, path, user, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path, headers: { 'x-user': user ?? '', 'content-type': 'application/json', ...headers } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, raw: b, h: res.headers, j: (() => { try { return b ? JSON.parse(b) : null; } catch { return null; } })() }));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  const site = { origin: 'https://tbhyep.preview.nebustudio.app' };
  const checkout = (body, headers = site, pid = P) => call('POST', `/api/public/shop/${pid}/checkout`, null, body, headers);
  const orders = () => db.from('forge_shop_orders').select('*').then((r) => r.data);
  return { db, call, checkout, orders, payments, sessions, calls, logs, sweep: () => pub.sweepStripe(), close: () => server.close() };
}
const cart = (items = [{ id: 'gummy-pack', qty: 2 }, { id: 'fruits-gummy-pack', qty: 1 }]) => ({ items, buyer: BUYER, ok: '/gracias.html', cancel: '/paquetes.html' });

test('catálogo, comprador y carrito: las reglas', () => {
  assert.deepEqual(parseCatalog([{ id: 'a', sku: 'spt-1', name: ' X ', price: 10.5 }]), { errors: [], catalog: [{ id: 'a', sku: 'SPT-1', name: 'X', price: 10.5 }] });
  for (const bad of [[{ id: 'a b', sku: 'S1', name: 'x', price: 1 }], [{ id: 'a', sku: '-', name: 'x', price: 1 }], [{ id: 'a', sku: 'S1', name: '', price: 1 }],
    [{ id: 'a', sku: 'S1', name: 'x', price: 0 }], [{ id: 'a', sku: 'S1', name: 'x', price: 1.005 }], [{ id: 'a', sku: 'S1', name: 'x', price: 1 }, { id: 'a', sku: 'S2', name: 'y', price: 1 }], 'x']) {
    assert.ok(parseCatalog(bad).errors.length, JSON.stringify(bad));
  }
  assert.equal(parseBuyer(BUYER).buyer.email, 'ana@example.com');
  assert.deepEqual(parseBuyer({ ...BUYER, postal_code: '6600', phone: '123', email: 'x', street: '' }).bad.sort(), ['email', 'phone', 'postal_code', 'street']);
  assert.deepEqual(priceCart([{ id: 'gummy-pack', qty: 2 }], CATALOG, 150), { lines: [{ id: 'gummy-pack', sku: 'SPT-PACK-001', name: 'Gummy Pack', qty: 2, price: 720 }], totalCents: 159000 });
  for (const bad of [[], [{ id: 'gummy-pack', qty: 0 }], [{ id: 'gummy-pack', qty: 1.5 }], [{ id: 'gummy-pack', qty: SHOP_LIMITS.qty + 1 }], [{ id: 'gummy-pack', qty: 1 }, { id: 'gummy-pack', qty: 1 }], 'x']) {
    assert.ok(priceCart(bad, CATALOG, 0).error, JSON.stringify(bad));
  }
  assert.equal(priceCart([{ id: 'nope', qty: 1 }], CATALOG, 0).error, 'Algún producto ya no está disponible');
  const o = { id: 'o1', total: 2710 };
  assert.equal(paysOrder({ status: 'approved', external_reference: 'o1', currency_id: 'MXN', transaction_amount: 2710 }, o), true);
  for (const p of [{ status: 'pending' }, { external_reference: 'o2' }, { currency_id: 'USD' }, { transaction_amount: 2709.99 }]) {
    assert.equal(paysOrder({ status: 'approved', external_reference: 'o1', currency_id: 'MXN', transaction_amount: 2710, ...p }, o), false, JSON.stringify(p));
  }
});

test('checkout: el precio sale de Ajustes (no del navegador), con envío; pedido pendiente con datos de envío; preferencia correcta', async () => {
  const w = world();
  try {
    const r = await w.checkout({ ...cart([{ id: 'gummy-pack', qty: 2, price: 1 }, { id: 'fruits-gummy-pack', qty: 1, precio: 1 }]), total: 1 });
    assert.equal(r.s, 200);
    assert.equal(r.h['access-control-allow-origin'], '*');
    assert.match(r.j.url, /^https:\/\/sandbox\.mercadopago\.com\.mx\//);   // llave TEST- → página de pruebas
    const [o] = await w.orders();
    assert.deepEqual([o.id, o.number, o.status, o.total, o.shipping, o.currency, o.mp_preference_id], [r.j.order_id, r.j.number, 'pendiente', 2710, 150, 'MXN', 'pref-1']);
    assert.match(o.number, /^W-[0-9A-F]{10}$/);
    assert.deepEqual(o.buyer, { ...BUYER, email: 'ana@example.com' });
    assert.notEqual(o.ip_hash, undefined);
    const pref = w.calls.find((c) => c.path === '/checkout/preferences');
    assert.equal(pref.auth, `Bearer ${TOKEN}`);
    assert.deepEqual(pref.body.items.map((i) => [i.id, i.title, i.quantity, i.unit_price, i.currency_id]),
      [['SPT-PACK-001', 'Gummy Pack', 2, 720, 'MXN'], ['SPT-PACK-003', 'Fruits & Gummy Pack', 1, 1120, 'MXN'], ['envio', 'Envío', 1, 150, 'MXN']]);
    assert.equal(pref.body.external_reference, o.id);
    assert.equal(pref.body.notification_url, `https://nebustudio.app/api/public/shop/${P}/mp`);
    assert.equal(pref.body.back_urls.success, `https://tbhyep.preview.nebustudio.app/gracias.html?wyrd_pedido=${o.id}`);
    assert.equal(pref.body.back_urls.failure, `https://tbhyep.preview.nebustudio.app/paquetes.html?wyrd_pedido=${o.id}`);
    assert.equal(r.raw.includes(TOKEN), false);
  } finally { w.close(); }
});

test('checkout: a dónde regresa el comprador lo decide Wyrd (vista previa con Origin null, o sitio ajeno → sitio oficial)', async () => {
  const w = world();
  try {
    const back = async (headers) => { await w.checkout(cart(), headers); return w.calls.filter((c) => c.path === '/checkout/preferences').pop().body.back_urls.success.split('?')[0]; };
    assert.equal(await back({ origin: 'null' }), 'https://spic.mx/gracias.html');   // vista previa (no-referrer)
    assert.equal(await back({}), 'https://spic.mx/gracias.html');
    assert.equal(await back({ origin: 'https://ladron.example' }), 'https://spic.mx/gracias.html');
    assert.equal(await back({ origin: 'https://tbhyep.preview.nebustudio.app' }), 'https://tbhyep.preview.nebustudio.app/gracias.html');
  } finally { w.close(); }
});

test('checkout: llave normal (APP_USR) → página de pago normal', async () => {
  const w = world({ shop: { mp_token_enc: enc('APP_USR-1234567890-abcdef-real'), catalog: CATALOG, shipping_fee: 0 } });
  try { assert.match((await w.checkout(cart())).j.url, /^https:\/\/www\.mercadopago\.com\.mx\//); } finally { w.close(); }
});

test('checkout: rechazos sin pedido ni llamada a Mercado Pago', async () => {
  const w = world();
  try {
    const cases = [
      [cart([{ id: 'nope', qty: 1 }]), 400], [cart([{ id: 'gummy-pack', qty: 0 }]), 400], [{ ...cart(), buyer: { ...BUYER, postal_code: 'abc' } }, 400],
      [{ items: [{ id: 'gummy-pack', qty: 1 }] }, 400],
    ];
    for (const [body, s] of cases) assert.equal((await w.checkout(body)).s, s, JSON.stringify(body).slice(0, 80));
    assert.equal((await w.checkout(cart(), { origin: 'https://x.mx' }, 'nope')).s, 404);
    assert.equal((await w.checkout(cart(), { origin: 'https://x.mx' }, P2)).s, 404);   // sitio sin tienda
    assert.deepEqual([(await w.orders()).length, w.calls.length], [0, 0]);
  } finally { w.close(); }
  const nosite = world({ shop: { mp_token_enc: enc(TOKEN), catalog: CATALOG, shipping_fee: 0 } });
  try {
    await nosite.db.from('forge_shop_settings').insert({ project_id: P2, mp_token_enc: enc(TOKEN), catalog: CATALOG, shipping_fee: 0 });
    assert.deepEqual((await nosite.checkout(cart(), {}, P2)).j, { error: 'Esta tienda aún no tiene dirección' });   // sin publicar ni vista previa
  } finally { nosite.close(); }
  const nokey = world({ shop: { mp_token_enc: null, catalog: CATALOG, shipping_fee: 0 } });
  try { assert.deepEqual((await nokey.checkout(cart())).j, { error: 'Esta tienda aún no recibe pagos' }); } finally { nokey.close(); }
  const down = world({ mp: { 'POST /checkout/preferences': () => ({ status: 500, body: null }) } });
  try { assert.equal((await down.checkout(cart())).s, 502); } finally { down.close(); }
  const capped = world({ limits: { ...SHOP_LIMITS, perIpHour: 2 } });
  try {
    for (let i = 0; i < 2; i++) assert.equal((await capped.checkout(cart())).s, 200);
    assert.equal((await capped.checkout(cart())).s, 429);
  } finally { capped.close(); }
});

test('aviso de Mercado Pago: solo un pago aprobado, de ese pedido, MXN y total exacto lo marca pagado (una vez)', async () => {
  const w = world();
  try {
    const { j } = await w.checkout(cart());
    const notice = (id, o = {}) => w.call('POST', `/api/public/shop/${P}/mp`, null, { type: 'payment', data: { id }, ...o });
    w.payments.set('111', { id: 111, status: 'approved', external_reference: j.order_id, currency_id: 'MXN', transaction_amount: 2709 });
    w.payments.set('222', { id: 222, status: 'rejected', external_reference: j.order_id, currency_id: 'MXN', transaction_amount: 2710 });
    for (const id of ['111', '222', '999']) assert.equal((await notice(id)).s, 200, id);
    assert.equal((await w.orders())[0].status, 'pendiente');
    w.payments.set('333', { id: 333, status: 'approved', external_reference: j.order_id, currency_id: 'MXN', transaction_amount: 2710 });
    assert.equal((await notice('333')).s, 200);
    const [o] = await w.orders();
    assert.deepEqual([o.status, o.mp_payment_id, o.paid_at], ['pagado', '333', '2026-12-23T18:00:00.000Z']);
    assert.equal((await w.call('POST', `/api/public/shop/${P}/mp?type=payment&data.id=333`, null, {})).s, 200);   // repetido, por query
    const before = w.calls.length;
    for (const b of [{ type: 'merchant_order', data: { id: '1' } }, { type: 'payment', data: { id: 'abc' } }, {}]) assert.equal((await w.call('POST', `/api/public/shop/${P}/mp`, null, b)).s, 200);
    assert.equal(w.calls.length, before);   // nada que revisar: ni se le pregunta a Mercado Pago
  } finally { w.close(); }
});

test('aviso: el pago de un pedido de OTRO sitio no cambia nada; Mercado Pago caído → 500 para que reintente', async () => {
  const w = world({ mp: { 'GET /v1/payments/:id': () => ({ status: 500, body: null }) } });
  try {
    await w.checkout(cart());
    assert.equal((await w.call('POST', `/api/public/shop/${P}/mp`, null, { type: 'payment', data: { id: '5' } })).s, 500);
  } finally { w.close(); }
  const x = world();
  try {
    const { j } = await x.checkout(cart());
    x.payments.set('7', { id: 7, status: 'approved', external_reference: j.order_id, currency_id: 'MXN', transaction_amount: 2710 });
    assert.equal((await x.call('POST', `/api/public/shop/${P2}/mp`, null, { type: 'payment', data: { id: '7' } })).s, 200);   // P2 no tiene llave
    assert.equal((await x.orders())[0].status, 'pendiente');
  } finally { x.close(); }
});

test('confirmar al regresar: pagado sí/no según Mercado Pago; pedido de otro sitio o inventado → 404', async () => {
  const w = world();
  try {
    const { j } = await w.checkout(cart());
    const confirm = (order_id, pid = P) => w.call('POST', `/api/public/shop/${pid}/confirm`, null, { order_id });
    assert.deepEqual((await confirm(j.order_id)).j, { paid: false, number: j.number });
    w.payments.set('9', { id: 9, status: 'approved', external_reference: j.order_id, currency_id: 'MXN', transaction_amount: 2710 });
    assert.deepEqual((await confirm(j.order_id)).j, { paid: true, number: j.number });
    assert.equal((await w.orders())[0].status, 'pagado');
    const n = w.calls.length;
    assert.deepEqual((await confirm(j.order_id)).j, { paid: true, number: j.number });
    assert.equal(w.calls.length, n);   // ya pagado: no vuelve a preguntar
    assert.equal((await confirm(j.order_id, P2)).s, 404);
    assert.equal((await confirm('99999999-2222-3333-4444-555555555555')).s, 404);
    assert.equal((await confirm('nope')).s, 404);
  } finally { w.close(); }
});

test('Ajustes: dueño o equipo ponen la llave (se prueba y va cifrada; nunca sale), productos y envío; cliente o extraño no', async () => {
  const w = world({ shop: null });
  try {
    for (const who of ['cli', 'nadie']) {
      assert.equal((await w.call('PUT', `/api/projects/${P}/shop/token`, who, { token: TOKEN })).s, 403, who);
      assert.equal((await w.call('PUT', `/api/projects/${P}/shop`, who, { catalog: CATALOG, shippingFee: 0 })).s, 403, who);
      assert.equal((await w.call('GET', `/api/projects/${P}/shop`, who)).s, 403, who);
    }
    for (const token of ['', 'sk_live_123', 'TEST-corto', 'TEST-con espacio 12345']) assert.deepEqual((await w.call('PUT', `/api/projects/${P}/shop/token`, 'owner', { token })).j, { error: 'token_invalid' });
    const r = await w.call('PUT', `/api/projects/${P}/shop/token`, 'dev1', { token: ` ${TOKEN} ` });
    assert.deepEqual([r.s, r.j.connected, r.j.nickname, r.j.userId, r.raw.includes(TOKEN), r.raw.includes(enc(TOKEN))], [200, true, 'SPICY_TEST', '987654', false, false]);
    const s = await w.call('PUT', `/api/projects/${P}/shop`, 'owner', { catalog: CATALOG, shippingFee: 150 });
    assert.deepEqual([s.j.connected, s.j.catalog, s.j.shippingFee, s.j.checkoutUrl], [true, CATALOG, 150, `https://nebustudio.app/api/public/shop/${P}/checkout`]);
    const [row] = (await w.db.from('forge_shop_settings').select('*')).data;
    assert.equal(row.mp_token_enc, enc(TOKEN));   // guardar productos no borra la llave
    assert.deepEqual((await w.call('PUT', `/api/projects/${P}/shop`, 'owner', { catalog: [{ id: 'x' }], shippingFee: -1 })).j.fields.sort(), ['0.name', '0.price', '0.sku', 'shippingFee']);
    assert.equal((await w.call('DELETE', `/api/projects/${P}/shop/token`, 'owner')).j.connected, false);
  } finally { w.close(); }
  const bad = world({ shop: null, mp: { 'GET /users/me': () => ({ status: 401, body: {} }) } });
  try { assert.deepEqual((await bad.call('PUT', `/api/projects/${P}/shop/token`, 'owner', { token: TOKEN })).j, { error: 'token_invalid' }); } finally { bad.close(); }
  const ar = world({ shop: null, mp: { 'GET /users/me': () => ({ status: 200, body: { id: 1, site_id: 'MLA' } }) } });
  try { assert.deepEqual((await ar.call('PUT', `/api/projects/${P}/shop/token`, 'owner', { token: TOKEN })).j, { error: 'not_mexico' }); } finally { ar.close(); }
});

test('panel del cliente: ve sus ventas con nombre y ciudad del comprador (sin dirección, teléfono ni correo); otros 404', async () => {
  const w = world();
  try {
    await w.checkout(cart());
    const r = await w.call('GET', `/api/client/groups/${G}/shop/orders`, 'cli');
    assert.equal(r.s, 200);
    assert.equal(r.j.enabled, true);
    assert.deepEqual(r.j.orders[0].buyer, { name: 'Ana López', city: 'Ciudad de México', state: 'CDMX' });
    assert.deepEqual([r.j.orders[0].status, r.j.orders[0].total, r.j.orders[0].items], ['pendiente', 2710, [{ name: 'Gummy Pack', qty: 2 }, { name: 'Fruits & Gummy Pack', qty: 1 }]]);
    for (const leak of ['Reforma', '5512', '55 1234', 'ana@example.com', 'ip_hash']) assert.equal(r.raw.includes(leak), false, leak);
    for (const who of ['owner', 'dev1', 'nadie']) assert.equal((await w.call('GET', `/api/client/groups/${G}/shop/orders`, who)).s, 404, who);
  } finally { w.close(); }
});

test('BX3c: pagado → un solo aviso aunque lleguen el regreso y el aviso de MP; rechazado o falso → ninguno', async () => {
  const seen = [];
  const w = world();
  try {
    // el mundo registra onPaid → globalThis.__shopPaid (lo que el servidor le daría a makeShopPaid)
    globalThis.__shopPaid = (o) => seen.push(o);
    const { j } = await w.checkout(cart());
    w.payments.set('41', { id: 41, status: 'rejected', external_reference: j.order_id, currency_id: 'MXN', transaction_amount: 2710 });
    await w.call('POST', `/api/public/shop/${P}/mp`, null, { type: 'payment', data: { id: '41' } });
    await w.call('POST', `/api/public/shop/${P}/mp`, null, { type: 'payment', data: { id: '999' } });
    assert.equal(seen.length, 0);
    w.payments.set('42', { id: 42, status: 'approved', external_reference: j.order_id, currency_id: 'MXN', transaction_amount: 2710 });
    await Promise.all([
      w.call('POST', `/api/public/shop/${P}/confirm`, null, { order_id: j.order_id }),
      w.call('POST', `/api/public/shop/${P}/mp`, null, { type: 'payment', data: { id: '42' } }),
    ]);
    await w.call('POST', `/api/public/shop/${P}/mp`, null, { type: 'payment', data: { id: '42' } });
    await new Promise((r) => setImmediate(r));
    assert.equal(seen.length, 1);
    assert.deepEqual([seen[0].number, seen[0].project_id, seen[0].total, seen[0].buyer.email], [j.number, P, 2710, 'ana@example.com']);
  } finally { delete globalThis.__shopPaid; w.close(); }
});

test('BX3c: makeShopPaid manda el correo «pedido pagado» con número, productos y envío, y avisa al cliente en la campana', async () => {
  const db = fakeDb({
    forge_projects: [{ id: P, name: 'S-PI-C Spicy' }], forge_form_destinations: [],
    crm_project_links: [{ group_id: G, forge_project_id: P }], crm_client_previews: [],
    crm_groups: [{ id: G, kind: 'project', deal_id: 'd1' }], deals: [{ id: 'd1', client_profile_id: 'cli' }], crm_deal_partners: [], notifications: [],
  });
  const sent = [];
  const siteMail = { send: async (m) => { sent.push(m); return { sent: true }; } };
  const onPaid = makeShopPaid({ db, siteMail });
  await onPaid({ project_id: P, number: 'W-CC50487C4F', total: 870, shipping: 150, paid_at: '2026-12-24T18:00:00Z', buyer: { name: 'Ana', email: 'ana@example.com' },
    items: [{ id: 'gummy-pack', sku: 'SPT-PACK-001', name: 'Gummy Pack', qty: 1, price: 720 }] });
  assert.equal(sent.length, 1);
  const m = sent[0];
  assert.deepEqual([m.event, m.to, m.projectId, m.values.pedido, m.values.nombre, m.values.negocio], ['order_paid', 'ana@example.com', P, 'W-CC50487C4F', 'Ana', 'S-PI-C Spicy']);
  assert.match(m.values.resumen, /1 × Gummy Pack/);
  assert.match(m.values.resumen, /1 × Envío/);
  assert.match(m.values.total, /870/);
  assert.equal(m.values.ayuda, '');   // BX4: sin a dónde responder no se invita a «responder este correo»
  await db.from('forge_form_destinations').insert({ project_id: P, email: 'tienda@spic.mx' });
  await onPaid({ project_id: P, number: 'W-2', total: 870, shipping: 150, paid_at: '2026-12-24T18:00:00Z', buyer: { name: 'Ana', email: 'ana@example.com' }, items: [] });
  assert.deepEqual([sent[1].replyTo, sent[1].values.ayuda], ['tienda@spic.mx', '¿Necesitas cancelar o cambiar algo? Responde este correo.']);
  const [n] = (await db.from('notifications').select('*')).data;   // la primera venta
  assert.deepEqual([n.user_id, n.type, n.title, n.payload.open, n.read], ['cli', 'shop', 'Nueva venta: W-CC50487C4F', '/portal', false]);
  assert.match(n.body, /870.*1 × Gummy Pack/);
  assert.equal(JSON.stringify(n).includes('ana@example.com'), false);   // el correo del comprador no va a la campana
});

test('RT1: el correo «pedido pagado» lleva «Sigue tu pedido aquí» si el almacén ya dejó el enlace; sin enlace, sin botón; el cliente lo ve en Ventas', async () => {
  const url = 'https://fulfillment.dev.biubox.io/pub/pedido/p1.prueba';
  const db = fakeDb({
    forge_projects: [{ id: P, name: 'S-PI-C' }], forge_form_destinations: [],
    forge_shop_orders: [{ id: 'o-1', project_id: P, number: 'W-1', tracking_url: url }, { id: 'o-2', project_id: P, number: 'W-2', tracking_url: null }],
    crm_project_links: [], crm_client_previews: [], crm_groups: [], deals: [], crm_deal_partners: [], notifications: [],
  });
  const sent = [];
  const onPaid = makeShopPaid({ db, siteMail: { send: async (m) => { sent.push(m); return { sent: true }; } } });
  const base = { project_id: P, total: 870, shipping: 150, paid_at: '2026-12-24T18:00:00Z', buyer: { name: 'Ana', email: 'ana@example.com' }, items: [] };
  await onPaid({ ...base, id: 'o-1', number: 'W-1' });
  await onPaid({ ...base, id: 'o-2', number: 'W-2' });
  assert.deepEqual(sent[0].link, { url, label: 'Sigue tu pedido aquí' });
  assert.equal(sent[1].link, null);
  const w = world();
  try {
    const { j } = await w.checkout(cart());
    await w.db.from('forge_shop_orders').update({ status: 'pagado', fulfillment_status: 'enviado', tracking_url: url }).eq('id', j.order_id);
    const v = await w.call('GET', `/api/client/groups/${G}/shop/orders`, 'cli');
    assert.equal(v.j.orders[0].tracking, url);
  } finally { w.close(); }
});

test('BX3b: Ajustes lista los rechazados por el almacén y el equipo los reenvía; el cliente ve el estado del almacén en Ventas', async () => {
  const w = world();
  try {
    const { j } = await w.checkout(cart());
    await w.db.from('forge_shop_orders').update({ status: 'pagado', fulfillment_status: 'rechazado', fulfillment_error: 'El SKU no existe' }).eq('id', j.order_id);
    const s = await w.call('GET', `/api/projects/${P}/shop`, 'owner');
    assert.deepEqual(s.j.rejected, [{ id: j.order_id, number: j.number, error: 'El SKU no existe' }]);
    const v = await w.call('GET', `/api/client/groups/${G}/shop/orders`, 'cli');
    assert.deepEqual(v.j.orders[0].warehouse, { status: 'rechazado', error: 'El SKU no existe' });
    const asked = [];
    globalThis.__retry = async (p, o) => { asked.push([p, o]); await w.db.from('forge_shop_orders').update({ fulfillment_status: 'enviado', fulfillment_error: null }).eq('id', o); return 'enviado'; };
    for (const who of ['cli', 'nadie']) assert.equal((await w.call('POST', `/api/projects/${P}/shop/orders/${j.order_id}/fulfill`, who)).s, 403, who);
    assert.equal((await w.call('POST', `/api/projects/${P}/shop/orders/nope/fulfill`, 'owner')).s, 404);
    const r = await w.call('POST', `/api/projects/${P}/shop/orders/${j.order_id}/fulfill`, 'dev1');
    assert.deepEqual([r.s, r.j.rejected, asked], [200, [], [[P, j.order_id]]]);
    assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/shop/orders`, 'cli')).j.orders[0].warehouse, { status: 'enviado', error: null });
    globalThis.__retry = async () => null;
    assert.equal((await w.call('POST', `/api/projects/${P}/shop/orders/${j.order_id}/fulfill`, 'owner')).s, 404);
  } finally { delete globalThis.__retry; w.close(); }
});

test('BX3b-C: el máximo de piezas por producto lo elige la tienda (50 si no eligió); el mensaje dice el número', async () => {
  assert.deepEqual(priceCart([{ id: 'gummy-pack', qty: 51 }], CATALOG, 0), { error: 'Puedes pedir hasta 50 piezas de cada paquete' });
  assert.equal(priceCart([{ id: 'gummy-pack', qty: 505 }], CATALOG, 0, 999).totalCents, 505 * 72000);
  const w = world({ shop: { mp_token_enc: enc(TOKEN), catalog: CATALOG, shipping_fee: 0, max_qty: 10 } });
  try {
    assert.deepEqual((await w.checkout(cart([{ id: 'gummy-pack', qty: 11 }]))).j, { error: 'Puedes pedir hasta 10 piezas de cada paquete' });
    assert.equal((await w.checkout(cart([{ id: 'gummy-pack', qty: 10 }]))).s, 200);
    assert.equal((await w.call('GET', `/api/projects/${P}/shop`, 'owner')).j.maxQty, 10);
    for (const bad of [0, 1000, 2.5, '20']) assert.deepEqual((await w.call('PUT', `/api/projects/${P}/shop`, 'owner', { catalog: CATALOG, shippingFee: 0, maxQty: bad })).j.fields, ['maxQty'], String(bad));
    const ok = await w.call('PUT', `/api/projects/${P}/shop`, 'owner', { catalog: CATALOG, shippingFee: 0, maxQty: 999 });
    assert.equal(ok.j.maxQty, 999);
    assert.equal((await w.checkout(cart([{ id: 'gummy-pack', qty: 505 }]))).s, 200);
  } finally { w.close(); }
});

test('BX5: /stock da piezas por producto; checkout con más de lo que hay → 409 claro, sin pedido ni Mercado Pago, y aviso al cliente (uno por hora)', async () => {
  const w = world({ shop: { mp_token_enc: enc(TOKEN), catalog: CATALOG, shipping_fee: 0, max_qty: 999 } });
  try {
    globalThis.__stock = { 'gummy-pack': 499, 'fruits-gummy-pack': 0 };
    const s = await w.call('GET', `/api/public/shop/${P}/stock`);
    assert.deepEqual([s.s, s.h['access-control-allow-origin'], s.j], [200, '*', { enabled: true, tracked: true, low: 10, stock: { 'gummy-pack': 499, 'fruits-gummy-pack': 0 }, delivery: 'biubox' }]);
    const a = await w.checkout(cart([{ id: 'gummy-pack', qty: 500 }]));
    assert.deepEqual([a.s, a.j.error], [409, 'Solo quedan 499 de Gummy Pack']);
    assert.equal((await w.checkout(cart([{ id: 'fruits-gummy-pack', qty: 1 }]))).j.error, 'Fruits & Gummy Pack está agotado');
    await w.checkout(cart([{ id: 'gummy-pack', qty: 600 }]));   // segundo intento del mismo producto en la hora: sin otro aviso
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([(await w.orders()).length, w.calls.length], [0, 0]);
    const bells = (await w.db.from('notifications').select('*')).data;
    assert.deepEqual(bells.map((n) => [n.user_id, n.title, n.body]), [
      ['cli', 'Alguien intentó comprar 500 Gummy Pack', 'Solo hay 499 en el almacén. No se cobró nada.'],
      ['cli', 'Alguien intentó comprar 1 Fruits & Gummy Pack', 'Está agotado en el almacén. No se cobró nada.'],
    ]);
    assert.equal((await w.checkout(cart([{ id: 'gummy-pack', qty: 499 }]))).s, 200);   // justo lo que hay: pasa
    globalThis.__stock = null;   // BiuBox no contestó: la venta pasa (A)
    assert.equal((await w.checkout(cart([{ id: 'fruits-gummy-pack', qty: 1 }]))).s, 200);
    assert.deepEqual((await w.call('GET', `/api/public/shop/${P}/stock`)).j.tracked, false);
    const js = await w.call('GET', '/api/public/shop/tienda.js');
    assert.deepEqual([js.s, js.h['content-type'], js.h['cross-origin-resource-policy']], [200, 'text/javascript; charset=utf-8', 'cross-origin']);
    assert.match(js.raw, /data-wyrd-producto/);
  } finally { delete globalThis.__stock; w.close(); }
});

const SK = 'sk_test_51SpicyPruebaDeStripe0123456789';

test('TG1 Ajustes: la llave de Stripe se prueba con Stripe y va cifrada; al conectarla cobra con Stripe; con las dos se elige; quitar una deja la otra', async () => {
  const w = world();
  try {
    assert.equal((await w.call('PUT', `/api/projects/${P}/shop/stripe`, 'cli', { key: SK })).s, 403);
    for (const key of ['', 'pk_test_123456789012', TOKEN, 'sk_test_con espacio']) assert.deepEqual((await w.call('PUT', `/api/projects/${P}/shop/stripe`, 'owner', { key })).j, { error: 'token_invalid' }, key);
    const r = await w.call('PUT', `/api/projects/${P}/shop/stripe`, 'dev1', { key: ` ${SK} ` });
    assert.deepEqual([r.s, r.j.provider, r.j.stripeConnected, r.j.stripeAccount, r.j.connected, r.raw.includes(SK)], [200, 'stripe', true, 'S-PI-C Spicy', true, false]);
    assert.equal(w.calls.find((c) => c.path === '/v1/account').auth, `Bearer ${SK}`);
    const [row] = (await w.db.from('forge_shop_settings').select('*')).data;
    assert.deepEqual([row.stripe_key_enc, row.mp_token_enc], [enc(SK), enc(TOKEN)]);   // la de Mercado Pago se queda
    assert.equal((await w.call('PUT', `/api/projects/${P}/shop/provider`, 'owner', { provider: 'mercadopago' })).j.provider, 'mercadopago');
    assert.equal((await w.call('PUT', `/api/projects/${P}/shop/provider`, 'owner', { provider: 'paypal' })).s, 400);
    assert.equal((await w.call('DELETE', `/api/projects/${P}/shop/token`, 'owner')).j.provider, 'stripe');   // sin Mercado Pago sigue con Stripe
    assert.deepEqual((await w.call('PUT', `/api/projects/${P}/shop/provider`, 'owner', { provider: 'mercadopago' })).j, { error: 'not_connected' });
    const d = (await w.call('DELETE', `/api/projects/${P}/shop/stripe`, 'owner')).j;
    assert.deepEqual([d.provider, d.stripeConnected, d.connected], ['mercadopago', false, false]);
  } finally { w.close(); }
  const bad = world({ mp: { 'GET /v1/account': () => ({ status: 401, body: { error: { message: 'Invalid API Key' } } }) } });
  try {
    assert.deepEqual((await bad.call('PUT', `/api/projects/${P}/shop/stripe`, 'owner', { key: SK })).j, { error: 'token_invalid' });
    assert.equal((await bad.call('GET', `/api/projects/${P}/shop`, 'owner')).j.provider, 'mercadopago');   // una llave mala no cambia con qué cobra
  } finally { bad.close(); }
});

test('TG1 checkout con Stripe: precios de Ajustes en centavos, envío, regreso decidido por Wyrd, una sola sesión por pedido; nada de Mercado Pago', async () => {
  const w = world({ shop: { provider: 'stripe', stripe_key_enc: enc(SK), mp_token_enc: enc(TOKEN), catalog: CATALOG, shipping_fee: 150 } });
  try {
    const r = await w.checkout({ ...cart(), total: 1 });
    assert.equal(r.s, 200);
    assert.match(r.j.url, /^https:\/\/checkout\.stripe\.com\//);
    const [o] = await w.orders();
    assert.deepEqual([o.pay_provider, o.total, o.status, o.stripe_session_id, o.mp_preference_id], ['stripe', 2710, 'pendiente', 'cs_test_' + o.id.slice(0, 8), undefined]);
    const c = w.calls.find((x) => x.path === '/v1/checkout/sessions');
    assert.deepEqual([c.auth, c.idem, c.body.mode, c.body.client_reference_id, c.body.customer_email], [`Bearer ${SK}`, `wyrd-${o.id}`, 'payment', o.id, 'ana@example.com']);
    const items = [0, 1, 2].map((i) => [c.body[`line_items[${i}][price_data][product_data][name]`], c.body[`line_items[${i}][price_data][unit_amount]`], c.body[`line_items[${i}][quantity]`], c.body[`line_items[${i}][price_data][currency]`]]);
    assert.deepEqual(items, [['Gummy Pack', '72000', '2', 'mxn'], ['Fruits & Gummy Pack', '112000', '1', 'mxn'], ['Envío', '15000', '1', 'mxn']]);
    assert.equal(c.body.success_url, `https://tbhyep.preview.nebustudio.app/gracias.html?wyrd_pedido=${o.id}`);
    assert.equal(c.body.cancel_url, `https://tbhyep.preview.nebustudio.app/paquetes.html?wyrd_pedido=${o.id}`);
    assert.equal(w.calls.some((x) => x.path === '/checkout/preferences'), false);
    assert.equal(r.raw.includes(SK), false);
  } finally { w.close(); }
});

test('TG1 pagado con Stripe: al regresar o en la revisión de 5 minutos; solo sesión pagada, del pedido, en pesos y por el total; un solo aviso', async () => {
  const w = world({ shop: { provider: 'stripe', stripe_key_enc: enc(SK), catalog: CATALOG, shipping_fee: 150 } });
  const avisos = [];
  globalThis.__shopPaid = (o) => avisos.push(o.number);
  try {
    const a = (await w.checkout(cart())).j;
    const b = (await w.checkout(cart([{ id: 'gummy-pack', qty: 1 }]))).j;
    const confirm = (id) => w.call('POST', `/api/public/shop/${P}/confirm`, null, { order_id: id });
    assert.deepEqual((await confirm(a.order_id)).j, { paid: false, number: a.number });   // todavía sin pagar
    const ses = (id) => w.sessions.get('cs_test_' + id.slice(0, 8));
    Object.assign(ses(a.order_id), { payment_status: 'paid', amount_total: 271000 - 1 });   // un centavo menos: no
    assert.equal((await confirm(a.order_id)).j.paid, false);
    Object.assign(ses(a.order_id), { amount_total: 271000, currency: 'usd' });   // otra moneda: no
    assert.equal((await confirm(a.order_id)).j.paid, false);
    Object.assign(ses(a.order_id), { currency: 'mxn' });
    assert.deepEqual((await confirm(a.order_id)).j, { paid: true, number: a.number });
    Object.assign(ses(b.order_id), { payment_status: 'paid', amount_total: 87000 });   // el comprador cerró la pestaña: lo encuentra la revisión
    await w.sweep();
    await w.sweep();
    assert.deepEqual((await confirm(a.order_id)).j.paid, true);
    await new Promise((r) => setTimeout(r, 20));
    const rows = await w.orders();
    assert.deepEqual(rows.map((o) => o.status), ['pagado', 'pagado']);
    assert.deepEqual(avisos.sort(), [a.number, b.number].sort());   // uno por pedido, aunque se revisó varias veces
  } finally { delete globalThis.__shopPaid; w.close(); }
});

test('TG1: los pedidos de Mercado Pago se siguen revisando con Mercado Pago aunque la tienda ya cobre con Stripe', async () => {
  const w = world();
  try {
    const a = (await w.checkout(cart())).j;
    await w.db.from('forge_shop_settings').update({ provider: 'stripe', stripe_key_enc: enc(SK) }).eq('project_id', P);
    w.payments.set('555', { id: 555, status: 'approved', external_reference: a.order_id, currency_id: 'MXN', transaction_amount: 2710 });
    assert.equal((await w.call('POST', `/api/public/shop/${P}/confirm`, null, { order_id: a.order_id })).j.paid, true);
    assert.equal(w.calls.filter((c) => c.path === '/v1/payments/search')[0].auth, `Bearer ${TOKEN}`);
  } finally { w.close(); }
});

test('TG2 sin envío: sin dirección se acepta, no se cobra envío, no se revisa inventario, nada va al almacén; Ajustes lo guarda y Ventas lo dice', async () => {
  const w = world();
  try {
    assert.deepEqual((await w.call('PUT', `/api/projects/${P}/shop`, 'owner', { catalog: CATALOG, shippingFee: 150, delivery: 'a-domicilio' })).j.fields, ['delivery']);
    const s = await w.call('PUT', `/api/projects/${P}/shop`, 'owner', { catalog: CATALOG, shippingFee: 150, delivery: 'ninguno' });
    assert.deepEqual([s.j.delivery, s.j.shippingFee], ['ninguno', 150]);   // el costo guardado se queda (por si regresa a envío)
    globalThis.__stock = { 'gummy-pack': 0 };   // aunque el almacén diga 0, sin envío no se revisa
    const r = await w.checkout({ items: [{ id: 'gummy-pack', qty: 1 }], buyer: { name: 'Ana López', phone: '55 1234 5678', email: 'ana@example.com' }, ok: '/gracias.html' });
    assert.equal(r.s, 200);
    const [o] = await w.orders();
    assert.deepEqual([o.delivery, o.shipping, o.total, o.buyer.street, o.buyer.postal_code], ['ninguno', 0, 720, '', '']);
    const pref = w.calls.find((c) => c.path === '/checkout/preferences');
    assert.deepEqual(pref.body.items.map((i) => i.title), ['Gummy Pack']);   // sin renglón de envío
    assert.equal((await w.call('GET', `/api/public/shop/${P}/stock`)).j.delivery, 'ninguno');
    w.payments.set('77', { id: 77, status: 'approved', external_reference: o.id, currency_id: 'MXN', transaction_amount: 720 });
    assert.equal((await w.call('POST', `/api/public/shop/${P}/confirm`, null, { order_id: o.id })).j.paid, true);
    const v = (await w.call('GET', `/api/client/groups/${G}/shop/orders`, 'cli')).j.orders[0];
    assert.deepEqual([v.delivery, v.warehouse], ['ninguno', null]);
    await w.call('PUT', `/api/projects/${P}/shop`, 'owner', { catalog: CATALOG, shippingFee: 150 });   // sin `delivery` → almacén
    assert.equal((await w.checkout({ items: [{ id: 'gummy-pack', qty: 1 }], buyer: { name: 'Ana', phone: '5512345678', email: 'a@b.mx' } })).j.fields.includes('street'), true);
  } finally { delete globalThis.__stock; w.close(); }
});
