import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { fakeDb } from './fakeDb.js';
import { registerBiubox, mxDay, BIUBOX_DEV_BASE } from './routes/biubox.js';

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

function world({ biubox = () => ({ status: 200, body: ACCOUNT }), conn = null, base } = {}) {
  const db = fakeDb({
    forge_projects: [{ id: P, user_id: 'owner', kind: 'static', deployment_url: 'spic.mx', count_visits: true }],
    profiles: [{ id: 'dev1', role: 'dev' }, { id: 'cli', role: 'cliente' }, { id: 'owner', role: 'cliente' }],
    crm_groups: [{ id: G, kind: 'project', deal_id: 'd1' }, { id: G2, kind: 'project', deal_id: 'd2' }],
    deals: [{ id: 'd1', client_profile_id: 'cli' }, { id: 'd2', client_profile_id: 'otro' }],
    crm_deal_partners: [{ deal_id: 'd1', profile_id: 'socio' }],
    crm_project_links: [{ group_id: G, forge_project_id: P }],
    crm_client_previews: [],
    forge_biubox_connections: conn ? [{ project_id: P, key_enc: enc(KEY), key_id: 'k7', account_name: 'Cliente de Prueba', expires_at: null, permissions: [], connected_at: '2026-12-23T00:00:00Z', ...conn }] : [],
  });
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: new URL(url), key: opts.headers['X-API-Key'], method: opts.method ?? 'GET' });
    const r = await biubox(new URL(url));
    if (r.throws) throw new Error('ECONNRESET');
    return { status: r.status, headers: new Map(Object.entries(r.headers ?? {})), json: async () => r.body };
  };
  const logs = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  registerBiubox(app, { supabaseAdmin: db, encryptAES256: enc, decryptAES256: dec, fetchImpl, now: () => NOW, logSitio: (...a) => logs.push(a.join(' ')), ...(base ? { apiBase: () => base } : {}) });
  const server = http.createServer(app).listen(0);
  const call = (method, path, user, body) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path, headers: { 'x-user': user, 'content-type': 'application/json' } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, raw: b, j: b ? JSON.parse(b) : null }));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  return { db, call, calls, logs, close: () => server.close() };
}
const rows = (w) => w.db.from('forge_biubox_connections').select('*').then((r) => r.data);

test('conectar: el dueño o el equipo pega la llave; se prueba con /account y se guarda cifrada; la llave nunca sale', async () => {
  for (const who of ['owner', 'dev1']) {
    const w = world();
    try {
      const r = await w.call('PUT', `/api/projects/${P}/biubox`, who, { key: `  ${KEY} ` });
      assert.equal(r.s, 200, who);
      assert.deepEqual(r.j, { connected: true, accountName: 'Cliente de Prueba', keyId: 'k7m2pq4xw3ab', expiresAt: '2027-03-23T18:30:00Z', permissions: ['orders.create', 'invoices.read'], connectedAt: '2026-12-23T03:00:00.000Z' });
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
    assert.deepEqual((await w.call('DELETE', `/api/projects/${P}/biubox`, 'owner')).j, { connected: false });
    assert.deepEqual(await rows(w), []);
    assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox`, 'cli')).j, { linked: true, connected: false, accountName: null, permissions: [] });
  } finally { w.close(); }
});

test('panel del cliente: el cliente y su socio ven las seis listas; otros reciben 404; solo GET a rutas fijas', async () => {
  const w = world({ conn: { permissions: ['invoices.read'] }, biubox: (u) => ({ status: 200, body: { from: u.pathname, has_more: false, next_cursor: null } }) });
  try {
    const want = { orders: '/orders', inventory: '/inventory', inbound: '/inbound-shipments', returns: '/returns', invoices: '/invoices', activity: '/activity' };
    for (const who of ['cli', 'socio']) {
      assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox`, who)).j, { linked: true, connected: true, accountName: 'Cliente de Prueba', permissions: ['invoices.read'] });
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
    assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox`, 'cli')).j, { linked: true, connected: false, accountName: null, permissions: [] });
    assert.deepEqual((await w.call('GET', `/api/client/groups/${G}/biubox/orders`, 'cli')).j, { error: 'not_connected' });
  } finally { w.close(); }
  const bad = world({ base: 'http://api.dev.biubox.io/fulfillment/v1' });
  try {
    assert.deepEqual((await bad.call('PUT', `/api/projects/${P}/biubox`, 'owner', { key: KEY })).j, { error: 'unreachable' });
    assert.equal(bad.calls.length, 0);
  } finally { bad.close(); }
  assert.equal(mxDay(NOW), '2026-12-22');
});
