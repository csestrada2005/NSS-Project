import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { fakeDb } from './fakeDb.js';
import { createHmac } from 'node:crypto';
import { registerBiubox, registerBiuboxWebhook, createBiuboxCache, verifyBiuboxSignature, mxDay, BIUBOX_DEV_BASE } from './routes/biubox.js';

// BX1: lo que importa es quién conecta (dueño o equipo), quién ve (cliente o socio del grupo), que la llave nunca salga,
// que a BiuBox solo vayan consultas a rutas fijas y que cada error se vea como algo entendible.
const P = '11111111-2222-3333-4444-555555555555';
const G = 'aaaaaaaa-2222-3333-4444-555555555555';
const G2 = 'bbbbbbbb-2222-3333-4444-555555555555';
const KEY = 'bbx_llaveDePrueba1234567890';
const ACCOUNT = { name: 'Cliente de Prueba', api_key_id: 'k7m2pq4xw3ab', expires_at: '2027-03-23T18:30:00Z', permissions: ['orders.create', 'invoices.read'] };
const NOW = Date.parse('2026-12-23T03:00:00Z');   // 22 dic en la Ciudad de México

const enc = (s) => `enc:${Buffer.from(s).toString('base64')}`;
const dec = (s) => { if (!s.startsWith('enc:')) throw new Error('bad'); return Buffer.from(s.slice(4), 'base64').toString(); };

function world({ biubox = () => ({ status: 200, body: ACCOUNT }), conn = null, base, clock = () => NOW, shop = [] } = {}) {
  const db = fakeDb({
    forge_projects: [{ id: P, user_id: 'owner', kind: 'static', deployment_url: 'spic.mx', count_visits: true }],
    profiles: [{ id: 'dev1', role: 'dev' }, { id: 'cli', role: 'cliente' }, { id: 'owner', role: 'cliente' }],
    crm_groups: [{ id: G, kind: 'project', deal_id: 'd1' }, { id: G2, kind: 'project', deal_id: 'd2' }],
    deals: [{ id: 'd1', client_profile_id: 'cli' }, { id: 'd2', client_profile_id: 'otro' }],
    crm_deal_partners: [{ deal_id: 'd1', profile_id: 'socio' }],
    crm_project_links: [{ group_id: G, forge_project_id: P }],
    crm_client_previews: [],
    forge_shop_orders: shop,
    forge_biubox_connections: conn ? [{ project_id: P, key_enc: enc(KEY), key_id: 'k7', account_name: 'Cliente de Prueba', expires_at: null, permissions: [], connected_at: '2026-12-23T00:00:00Z', ...conn }] : [],
  }, { unique: { forge_biubox_events: (n, rows) => rows.some((r) => r.project_id === n.project_id && r.event_id === n.event_id) } });
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: new URL(url), key: opts.headers['X-API-Key'], method: opts.method ?? 'GET' });
    const r = await biubox(new URL(url));
    if (r.throws) throw new Error('ECONNRESET');
    return { status: r.status, headers: new Map(Object.entries(r.headers ?? {})), json: async () => r.body };
  };
  const logs = [];
  const app = express();
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  const cache = createBiuboxCache();
  registerBiuboxWebhook(app, express, { getDb: () => db, decryptAES256: dec, cache, now: clock, logSitio: (...a) => logs.push(a.join(' ')) });
  app.use(express.json());
  registerBiubox(app, { cache, supabaseAdmin: db, encryptAES256: enc, decryptAES256: dec, fetchImpl, now: () => NOW, logSitio: (...a) => logs.push(a.join(' ')), ...(base ? { apiBase: () => base } : {}) });
  const server = http.createServer(app).listen(0);
  const call = (method, path, user, body) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path, headers: { 'x-user': user, 'content-type': 'application/json' } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, raw: b, j: b ? JSON.parse(b) : null }));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  /** POST crudo (como BiuBox): cuerpo tal cual y encabezados propios. */
  const hook = (body, headers = {}, path = `/api/biubox/avisos/${P}`) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method: 'POST', path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject); req.end(body);
  });
  return { db, call, hook, calls, logs, close: () => server.close() };
}
const rows = (w) => w.db.from('forge_biubox_connections').select('*').then((r) => r.data);

test('conectar: el dueño o el equipo pega la llave; se prueba con /account y se guarda cifrada; la llave nunca sale', async () => {
  for (const who of ['owner', 'dev1']) {
    const w = world();
    try {
      const r = await w.call('PUT', `/api/projects/${P}/biubox`, who, { key: `  ${KEY} ` });
      assert.equal(r.s, 200, who);
      assert.deepEqual(r.j, { connected: true, accountName: 'Cliente de Prueba', keyId: 'k7m2pq4xw3ab', expiresAt: '2027-03-23T18:30:00Z', permissions: ['orders.create', 'invoices.read'], connectedAt: '2026-12-23T03:00:00.000Z', webhookUrl: `https://nebustudio.app/api/biubox/avisos/${P}`, hasWebhookSecret: false, lastEventAt: null, lastEventType: null });
      assert.equal(r.raw.includes(KEY), false);
      assert.deepEqual([w.calls.length, w.calls[0].url.href, w.calls[0].key, w.calls[0].method], [1, `${BIUBOX_DEV_BASE}/account`, KEY, 'GET']);
      const [row] = await rows(w);
      assert.deepEqual([row.key_enc, row.connected_by], [enc(KEY), who]);
      const g = await w.call('GET', `/api/projects/${P}/biubox`, who);
      assert.deepEqual([g.j.connected, g.raw.includes(KEY), g.raw.includes('key_enc'), g.raw.includes(enc(KEY))], [true, false, false, false]);
    } finally { w.close(); }
  }
});

test('conectar: llave que BiuBox rechaza o con mala forma → «no es válida» y no se guarda nada', async () => {
  const w = world({ biubox: () => ({ status: 401, body: { code: 'invalid_api_key' } }) });
  try {
    assert.deepEqual((await w.call('PUT', `/api/projects/${P}/biubox`, 'owner', { key: 'bbx_prueba_incorrecta' })).j, { error: 'key_invalid' });
    for (const key of ['', 'sk_live_xxxxxxxx', 'bbx_ con espacio', 42, 'bbx_' + 'a'.repeat(400)]) {
      const r = await w.call('PUT', `/api/projects/${P}/biubox`, 'owner', { key });
      assert.deepEqual([r.s, r.j.error], [400, 'key_invalid'], String(key));
    }
    assert.equal(w.calls.length, 1);   // las de mala forma ni llegan a BiuBox
    assert.deepEqual(await rows(w), []);
  } finally { w.close(); }
  const down = world({ biubox: () => ({ throws: true }) });
  try {
    assert.deepEqual((await down.call('PUT', `/api/projects/${P}/biubox`, 'owner', { key: KEY })).j, { error: 'unreachable' });
    assert.deepEqual(await rows(down), []);
  } finally { down.close(); }
});

test('conectar y desconectar: un cliente o un extraño no pueden; desconectar borra la llave', async () => {
  const w = world({ conn: {} });
  try {
    for (const who of ['cli', 'socio', 'nadie']) {
      assert.equal((await w.call('PUT', `/api/projects/${P}/biubox`, who, { key: KEY })).s, 403, who);
      assert.equal((await w.call('DELETE', `/api/projects/${P}/biubox`, who)).s, 403, who);
      assert.equal((await w.call('GET', `/api/projects/${P}/biubox`, who)).s, 403, who);
    }
    assert.equal(w.calls.length, 0);
    assert.deepEqual((await w.call('DELETE', `/api/projects/${P}/biubox`, 'owner')).j, { connected: false, webhookUrl: `https://nebustudio.app/api/biubox/avisos/${P}`, hasWebhookSecret: false, lastEventAt: null, lastEventType: null });
    assert.deepEqual(await rows(w), []);
    assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox`, 'cli')).j, { linked: true, connected: false, accountName: null, permissions: [], lastEventAt: null });
  } finally { w.close(); }
});

test('panel del cliente: el cliente y su socio ven las seis listas; otros reciben 404; solo GET a rutas fijas', async () => {
  const w = world({ conn: { permissions: ['invoices.read'] }, biubox: (u) => ({ status: 200, body: { from: u.pathname, has_more: false, next_cursor: null } }) });
  try {
    const want = { orders: '/orders', inventory: '/inventory', inbound: '/inbound-shipments', returns: '/returns', invoices: '/invoices', activity: '/activity' };
    for (const who of ['cli', 'socio']) {
      assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox`, who)).j, { linked: true, connected: true, accountName: 'Cliente de Prueba', permissions: ['invoices.read'], lastEventAt: null });
      for (const [sec, path] of Object.entries(want)) {
        const r = await w.call('GET', `/api/client/groups/${G}/biubox/${sec}`, who);
        assert.deepEqual([r.s, r.j.from], [200, `/fulfillment/v1${path}`], `${who} ${sec}`);
      }
    }
    assert.equal(w.calls.length, 6);   // el socio leyó lo mismo dentro de los 30 s: de la memoria
    assert.ok(w.calls.every((c) => c.method === 'GET' && c.key === KEY));
    const o = w.calls[0].url.searchParams;
    assert.deepEqual([o.get('start_date'), o.get('end_date'), o.get('limit'), o.get('include_items')], [mxDay(NOW, 30), '2026-12-22', '50', 'true']);
    for (const who of ['otro', 'dev1', 'owner', 'nadie']) assert.equal((await w.call('GET', `/api/client/groups/${G}/biubox/orders`, who)).s, 404, String(who));
    assert.equal((await w.call('GET', `/api/client/groups/${G2}/biubox/orders`, 'socio')).s, 404);
    for (const sec of ['account', 'orders%2F..%2Fcancel', '__proto__', 'constructor']) assert.equal((await w.call('GET', `/api/client/groups/${G}/biubox/${sec}`, 'cli')).s, 404, sec);
    assert.equal(w.calls.length, 6);
  } finally { w.close(); }
});

test('panel del cliente: «Ver más» manda el cursor tal cual; un cursor raro no llega a BiuBox', async () => {
  const w = world({ conn: {}, biubox: () => ({ status: 200, body: { returns: [], next_cursor: null } }) });
  try {
    assert.equal((await w.call('GET', `/api/client/groups/${G}/biubox/returns?cursor=c1.Xk9`, 'cli')).s, 200);
    assert.equal(w.calls[0].url.searchParams.get('cursor'), 'c1.Xk9');
    assert.equal((await w.call('GET', `/api/client/groups/${G}/biubox/returns?cursor=${'x'.repeat(2001)}`, 'cli')).s, 400);
    assert.equal((await w.call('GET', `/api/client/groups/${G}/biubox/returns?cursor=a&cursor=b`, 'cli')).s, 400);
    assert.equal(w.calls.length, 1);
  } finally { w.close(); }
});

test('panel del cliente: cada error de BiuBox se ve como algo entendible, sin el mensaje crudo', async () => {
  const cases = [
    [{ status: 401, body: { code: 'invalid_api_key', message: 'The API key is not valid.' } }, 502, { error: 'key_invalid' }],
    [{ status: 403, body: { code: 'permission_denied' } }, 403, { error: 'no_permission' }],
    [{ status: 404, body: { code: 'route_not_found' } }, 404, { error: 'unavailable' }],
    [{ status: 429, headers: { 'retry-after': '7' }, body: { code: 'rate_limited' } }, 503, { error: 'busy', retryAfter: 7 }],
    [{ status: 503, body: { code: 'wait_for_turn' } }, 503, { error: 'busy', retryAfter: null }],
    [{ status: 500, body: null }, 502, { error: 'unreachable' }],
    [{ throws: true }, 502, { error: 'unreachable' }],
  ];
  for (const [answer, s, j] of cases) {
    const w = world({ conn: {}, biubox: () => answer });
    try {
      const r = await w.call('GET', `/api/client/groups/${G}/biubox/invoices`, 'cli');
      assert.deepEqual([r.s, r.j], [s, j], JSON.stringify(answer));
      await w.call('GET', `/api/client/groups/${G}/biubox/invoices`, 'cli');
      assert.equal(w.calls.length, 2);   // un error no se guarda en memoria
    } finally { w.close(); }
  }
});

test('sin llave o sin sitio ligado: el panel lo dice y no llama a BiuBox; una dirección de API que no es https no se usa', async () => {
  const w = world();
  try {
    assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox`, 'cli')).j, { linked: true, connected: false, accountName: null, permissions: [], lastEventAt: null });
    assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox/orders`, 'cli')).j, { error: 'not_connected' });
  } finally { w.close(); }
  const bad = world({ base: 'http://api.dev.biubox.io/fulfillment/v1' });
  try {
    assert.deepEqual((await bad.call('PUT', `/api/projects/${P}/biubox`, 'owner', { key: KEY })).j, { error: 'unreachable' });
    assert.equal(bad.calls.length, 0);
  } finally { bad.close(); }
  assert.equal(mxDay(NOW), '2026-12-22');
});

// ---------------------------------------------------------------------------
// BX2: avisos (webhooks) de BiuBox. Firma sobre los bytes tal como llegan; un aviso se procesa una sola vez; solo lo importante notifica.
const SECRET = 'whsec_pruebaDeBiubox_1234567890';
const sign = (body, { secret = SECRET, t = Math.floor(NOW / 1000) } = {}) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
const evt = (o = {}) => JSON.stringify({ id: 'evt_k7m2pq4xw3abk7m2pq4xw3ab', type: 'order.delivered', created_at: '2026-12-23T02:59:00Z', test: false, data: { object_type: 'order', number: 'PED-1001', change: 'delivered' }, ...o });
const settle = () => new Promise((ok) => setTimeout(ok, 30));   // lo de después del 204
const events = (w) => w.db.from('forge_biubox_events').select('*').then((r) => r.data);
const notes = (w) => w.db.from('notifications').select('*').then((r) => r.data ?? []);

test('BX2 firma: buena, mala, vieja, sin encabezado y con dos v1 (cambio de secreto)', () => {
  const body = Buffer.from(evt());
  assert.equal(verifyBiuboxSignature(sign(evt()), body, SECRET, NOW), true);
  assert.equal(verifyBiuboxSignature(sign(evt(), { secret: 'otro-secreto-cualquiera' }), body, SECRET, NOW), false);
  assert.equal(verifyBiuboxSignature(sign(evt()), Buffer.from(evt() + ' '), SECRET, NOW), false);   // un espacio cambia la firma
  assert.equal(verifyBiuboxSignature(sign(evt(), { t: Math.floor(NOW / 1000) - 301 }), body, SECRET, NOW), false);
  assert.equal(verifyBiuboxSignature(sign(evt(), { t: Math.floor(NOW / 1000) + 299 }), body, SECRET, NOW), true);
  assert.equal(verifyBiuboxSignature(undefined, body, SECRET, NOW), false);
  assert.equal(verifyBiuboxSignature('t=abc,v1=00', body, SECRET, NOW), false);
  assert.equal(verifyBiuboxSignature(sign(evt()), body, null, NOW), false);
  const two = `${sign(evt(), { secret: 'secreto-viejo-de-24-horas' })},v1=${sign(evt()).split('v1=')[1]}`;
  assert.equal(verifyBiuboxSignature(two, body, SECRET, NOW), true);
});

test('BX2 aviso: con firma buena se guarda, contesta 204, borra la memoria y notifica al cliente y su socio', async () => {
  const w = world({ conn: { webhook_secret_enc: enc(SECRET) }, biubox: () => ({ status: 200, body: { orders: [], next_cursor: null } }) });
  try {
    await w.call('GET', `/api/client/groups/${G}/biubox/orders`, 'cli');   // queda en memoria
    assert.equal(await w.hook(evt(), { 'x-biubox-signature': sign(evt()) }), 204);
    await settle();
    const [e] = await events(w);
    assert.deepEqual([e.event_id, e.type, e.number, e.change, e.occurred_at], ['evt_k7m2pq4xw3abk7m2pq4xw3ab', 'order.delivered', 'PED-1001', 'delivered', '2026-12-23T02:59:00.000Z']);
    const n = await notes(w);
    assert.deepEqual(n.map((x) => x.user_id).sort(), ['cli', 'socio']);
    assert.deepEqual([n[0].type, n[0].title, n[0].payload.open, n[0].payload.group_id], ['biubox', 'Pedido entregado', '/portal', undefined]);
    assert.match(n[0].body, /PED-1001/);
    const st = (await w.call('GET', `/api/client/groups/${G}/biubox`, 'cli')).j;
    assert.equal(st.lastEventAt, '2026-12-23T03:00:00.000Z');
    await w.call('GET', `/api/client/groups/${G}/biubox/orders`, 'cli');
    assert.equal(w.calls.length, 2);   // el aviso borró la memoria: la lista se volvió a pedir
    const adm = (await w.call('GET', `/api/projects/${P}/biubox`, 'owner')).j;
    assert.deepEqual([adm.hasWebhookSecret, adm.lastEventType, adm.raw], [true, 'order.delivered', undefined]);
  } finally { w.close(); }
});

test('BX2 aviso: repetido no se procesa dos veces; prueba y eventos sin importancia no notifican', async () => {
  const w = world({ conn: { webhook_secret_enc: enc(SECRET) } });
  try {
    for (let i = 0; i < 2; i++) assert.equal(await w.hook(evt(), { 'x-biubox-signature': sign(evt()) }), 204);
    await settle();
    assert.deepEqual([(await events(w)).length, (await notes(w)).length], [1, 2]);   // una fila; una notificación por persona
    const quiet = [
      evt({ id: 'evt_test', type: 'test', test: true, data: { message: 'Test event from Biubox.' } }),
      evt({ id: 'evt_ship', type: 'order.shipped' }),
      evt({ id: 'evt_req', type: 'return.requested', data: { number: 'r1', change: 'approved', order_number: 'PED-1' } }),
      evt({ id: 'evt_t2', type: 'order.delivered', test: true }),
    ];
    for (const b of quiet) assert.equal(await w.hook(b, { 'x-biubox-signature': sign(b) }), 204);
    await settle();
    assert.deepEqual([(await events(w)).length, (await notes(w)).length], [5, 2]);
    const req = evt({ id: 'evt_req2', type: 'return.requested', data: { number: 'r2', change: 'pending', order_number: 'PED-7' } });
    assert.equal(await w.hook(req, { 'x-biubox-signature': sign(req) }), 204);
    await settle();
    assert.match((await notes(w)).at(-1).body, /PED-7/);
  } finally { w.close(); }
});

test('BX2 aviso: firma mala, sin secreto, sitio desconocido o cuerpo raro → no se guarda nada', async () => {
  const w = world({ conn: { webhook_secret_enc: enc(SECRET) } });
  try {
    assert.equal(await w.hook(evt()), 401);
    assert.equal(await w.hook(evt(), { 'x-biubox-signature': sign(evt(), { secret: 'adivinado-1234567890' }) }), 401);
    assert.equal(await w.hook(evt(), { 'x-biubox-signature': sign(evt(), { t: Math.floor(NOW / 1000) - 600 }) }), 401);
    assert.equal(await w.hook(evt(), { 'x-biubox-signature': sign(evt()) }, '/api/biubox/avisos/99999999-2222-3333-4444-555555555555'), 401);
    assert.equal(await w.hook(evt(), { 'x-biubox-signature': sign(evt()) }, '/api/biubox/avisos/nope'), 401);
    assert.equal(await w.hook('no-json', { 'x-biubox-signature': sign('no-json') }), 400);
    const noId = JSON.stringify({ type: 'order.delivered' });
    assert.equal(await w.hook(noId, { 'x-biubox-signature': sign(noId) }), 400);
    await settle();
    assert.deepEqual([(await events(w)).length, (await notes(w)).length], [0, 0]);
  } finally { w.close(); }
  const none = world({ conn: {} });   // conectado, sin secreto todavía
  try {
    assert.equal(await none.hook(evt(), { 'x-biubox-signature': sign(evt()) }), 401);
  } finally { none.close(); }
});

test('BX2 aviso: se guardan solo 90 días', async () => {
  const w = world({ conn: { webhook_secret_enc: enc(SECRET) } });
  try {
    await w.db.from('forge_biubox_events').insert({ project_id: P, event_id: 'viejo', type: 'order.shipped', received_at: '2026-09-01T00:00:00.000Z' });
    assert.equal(await w.hook(evt(), { 'x-biubox-signature': sign(evt()) }), 204);
    await settle();
    assert.deepEqual((await events(w)).map((e) => e.event_id), ['evt_k7m2pq4xw3abk7m2pq4xw3ab']);
  } finally { w.close(); }
});

test('BX2 Ajustes: el dueño o el equipo pegan y quitan el secreto; nunca sale; sin llave no hay dónde guardarlo', async () => {
  const w = world({ conn: {} });
  try {
    for (const who of ['cli', 'socio', 'nadie']) assert.equal((await w.call('PUT', `/api/projects/${P}/biubox/webhook`, who, { secret: SECRET })).s, 403, who);
    for (const secret of ['', 'corto', 'con espacio adentro 1234567', 7]) assert.deepEqual((await w.call('PUT', `/api/projects/${P}/biubox/webhook`, 'owner', { secret })).j, { error: 'secret_invalid' });
    const r = await w.call('PUT', `/api/projects/${P}/biubox/webhook`, 'dev1', { secret: ` ${SECRET} ` });
    assert.deepEqual([r.s, r.j.hasWebhookSecret, r.raw.includes(SECRET), r.raw.includes(enc(SECRET))], [200, true, false, false]);
    assert.equal((await rows(w))[0].webhook_secret_enc, enc(SECRET));
    await w.call('PUT', `/api/projects/${P}/biubox`, 'owner', { key: KEY });   // cambiar la llave conserva el secreto
    assert.equal((await rows(w))[0].webhook_secret_enc, enc(SECRET));
    assert.equal((await w.call('DELETE', `/api/projects/${P}/biubox/webhook`, 'owner')).j.hasWebhookSecret, false);
    await w.call('DELETE', `/api/projects/${P}/biubox`, 'owner');
    assert.deepEqual((await w.call('PUT', `/api/projects/${P}/biubox/webhook`, 'owner', { secret: SECRET })).j, { error: 'not_connected' });
  } finally { w.close(); }
});

test('BX4: BiuBox cancela un pedido de la tienda → Ventas lo marca y la campana pide devolver el dinero; otro pedido → aviso genérico', async () => {
  const shop = [
    { id: 'o1', project_id: P, number: 'W-CC50487C4F', status: 'pagado', total: 870, fulfillment_ref: '4512', canceled_at: null },
    { id: 'o2', project_id: P, number: 'W-AAAA', status: 'pagado', total: 2710, fulfillment_ref: null, canceled_at: null },
    { id: 'o3', project_id: 'otro', number: 'W-BBBB', status: 'pagado', total: 1, fulfillment_ref: '9999', canceled_at: null },
  ];
  const w = world({ conn: { webhook_secret_enc: enc(SECRET) }, shop });
  try {
    const send = async (id, number, extra = {}) => { const b = evt({ id, type: 'order.canceled', data: { object_type: 'order', number, change: 'canceled' }, ...extra }); assert.equal(await w.hook(b, { 'x-biubox-signature': sign(b) }), 204); await settle(); };
    await send('evt_c1', '4512');      // por el número de BiuBox
    await send('evt_c2', 'W-AAAA');    // por nuestro W-
    await send('evt_c3', '9999');      // es de otro sitio: aquí no existe
    await send('evt_c4', 'W-BBBB', { test: true });   // prueba del portal: nada
    const rows = (await w.db.from('forge_shop_orders').select('*')).data;
    assert.deepEqual(rows.map((o) => [o.id, o.canceled_at]), [['o1', '2026-12-23T03:00:00.000Z'], ['o2', '2026-12-23T03:00:00.000Z'], ['o3', null]]);
    const n = (await notes(w)).filter((x) => x.user_id === 'cli').map((x) => [x.title, x.body]);
    assert.deepEqual(n, [
      ['Se canceló W-CC50487C4F en el almacén', 'Devuélvele $870.00 al comprador desde Mercado Pago.'],
      ['Se canceló W-AAAA en el almacén', 'Devuélvele $2,710.00 al comprador desde Mercado Pago.'],
      ['Pedido cancelado en el almacén', 'Se canceló el pedido 9999 en el almacén.'],
    ]);
  } finally { w.close(); }
});
