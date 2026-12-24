import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakeDb.js';
import { makeShopFulfill, biuboxOrderBody, FULFILL_LIMITS } from './shopFulfill.js';

// BX3b: un pedido pagado va solo a BiuBox, una sola vez (Idempotency-Key = pedido), con SKU, cantidad y dirección;
// BiuBox caído → reintenta sin duplicar; lo rechaza → «rechazado» con motivo y aviso al cliente; sin BiuBox → no se toca.
const P = '11111111-2222-3333-4444-555555555555';
const G = 'aaaaaaaa-2222-3333-4444-555555555555';
const KEY = 'bbx_llave_de_prueba_123';
const enc = (s) => `enc:${s}`;
const dec = (s) => { if (!s.startsWith('enc:')) throw new Error('bad'); return s.slice(4); };
const BUYER = { name: 'Ana López', street: 'Av. Reforma 123', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postal_code: '06600', phone: '5512345678', email: 'ana@example.com' };
const ORDER = { id: 'o-1', project_id: P, number: 'W-CC50487C4F', status: 'pagado', paid_at: '2026-12-24T18:00:00.000Z', buyer: BUYER,
  items: [{ id: 'gummy-pack', sku: 'SPT-PACK-001', name: 'Gummy Pack', qty: 2, price: 720 }, { id: 'spicy-sampler', sku: 'SPT-PACK-004', name: 'Spicy Sampler', qty: 1, price: 1260 }] };

function world({ biubox = true, replies = [], tracking = { status: 200, body: { number: 'W-CC50487C4F', tracking_page_url: null } } } = {}) {
  let t = Date.parse('2026-12-24T18:00:00Z');
  const db = fakeDb({
    forge_biubox_connections: biubox ? [{ project_id: P, key_enc: enc(KEY) }] : [],
    forge_shop_orders: [{ ...ORDER, fulfillment_status: null, fulfillment_attempts: 0 }],
    crm_project_links: [{ group_id: G, forge_project_id: P }], crm_client_previews: [],
    crm_groups: [{ id: G, kind: 'project', deal_id: 'd1' }], deals: [{ id: 'd1', client_profile_id: 'cli' }], crm_deal_partners: [], notifications: [],
  });
  const calls = [];
  const gets = [];
  const fetchImpl = async (url, o) => {
    if (!o.method) {   // RT1: GET /orders/{n} para el enlace de rastreo
      gets.push({ url, headers: o.headers });
      if (tracking.throws) throw Object.assign(new Error('x'), { name: 'TimeoutError' });
      return { ok: tracking.status < 300, status: tracking.status, json: async () => tracking.body };
    }
    calls.push({ url, headers: o.headers, body: JSON.parse(o.body) });
    const r = replies.length > 1 ? replies.shift() : replies[0] ?? { status: 201, body: { number: 'W-CC50487C4F', status: 'pending', already_existed: false } };
    if (r.throws) throw Object.assign(new Error('x'), { name: 'TimeoutError' });
    return { status: r.status, json: async () => r.body };
  };
  const f = makeShopFulfill({ db, decryptAES256: dec, fetchImpl, now: () => t, apiBase: () => 'https://api.dev.biubox.io/fulfillment/v1' });
  const row = async () => (await db.from('forge_shop_orders').select('*')).data[0];
  const bells = async () => (await db.from('notifications').select('*')).data;
  return { db, f, calls, gets, row, bells, tick: (ms) => { t += ms; } };
}

test('el pedido como lo pide BiuBox: referencia W-…, SKU y cantidad, dirección completa, espera piezas si faltan', () => {
  assert.deepEqual(biuboxOrderBody(ORDER), {
    reference: 'W-CC50487C4F', items: [{ sku: 'SPT-PACK-001', quantity: 2 }, { sku: 'SPT-PACK-004', quantity: 1 }],
    address: { name: 'Ana López', street: 'Av. Reforma 123', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postal_code: '06600', phone: '5512345678', email: 'ana@example.com' },
    shortage_policy: 'wait',
  });
  assert.equal('neighborhood' in biuboxOrderBody({ ...ORDER, buyer: { ...BUYER, neighborhood: '' } }).address, false);
});

test('pagado + BiuBox conectado → se manda una vez (llave y clave de idempotencia) y queda «enviado»; un segundo aviso no lo repite', async () => {
  const w = world();
  assert.equal(await w.f.start(ORDER), 'enviado');
  assert.equal(await w.f.start(ORDER), null);   // el regreso y el aviso de Mercado Pago llegan juntos: solo uno lo manda
  assert.equal(w.calls.length, 1);
  const c = w.calls[0];
  assert.equal(c.url, 'https://api.dev.biubox.io/fulfillment/v1/orders');
  assert.deepEqual([c.headers['X-API-Key'], c.headers['Idempotency-Key']], [KEY, 'wyrd-o-1']);
  assert.equal(c.body.reference, 'W-CC50487C4F');
  const r = await w.row();
  assert.deepEqual([r.fulfillment_status, r.fulfillment_ref, r.fulfillment_error, r.fulfillment_attempts, r.fulfillment_next_at], ['enviado', 'W-CC50487C4F', null, 1, null]);
  assert.equal((await w.bells()).length, 0);
});

test('sin BiuBox conectado → el pedido no se toca (sigue como antes de BX3b)', async () => {
  const w = world({ biubox: false });
  assert.equal(await w.f.start(ORDER), null);
  assert.deepEqual([w.calls.length, (await w.row()).fulfillment_status], [0, null]);
});

test('BiuBox caído o saturado → «pendiente», reintenta más tarde con la MISMA clave y luego queda enviado', async () => {
  const w = world({ replies: [{ status: 503, body: { error: 'busy' } }, { throws: true }, { status: 429, body: {} }, { status: 201, body: { number: 'W-CC50487C4F' } }] });
  assert.equal(await w.f.start(ORDER), 'pendiente');
  let r = await w.row();
  assert.deepEqual([r.fulfillment_status, r.fulfillment_attempts, r.fulfillment_next_at], ['pendiente', 1, '2026-12-24T18:05:00.000Z']);
  assert.equal(await w.f.sweep(), 0);   // todavía no toca
  w.tick(5 * 60_000);
  assert.equal(await w.f.sweep(), 1);   // falla de red
  assert.equal((await w.row()).fulfillment_next_at, '2026-12-24T18:15:00.000Z');
  w.tick(10 * 60_000);
  await w.f.sweep();   // 429
  w.tick(15 * 60_000);
  await w.f.sweep();   // 201
  r = await w.row();
  assert.deepEqual([r.fulfillment_status, r.fulfillment_attempts], ['enviado', 4]);
  assert.deepEqual(new Set(w.calls.map((c) => c.headers['Idempotency-Key'])), new Set(['wyrd-o-1']));
});

test('BiuBox no contesta en ~24 h (30 intentos) → «rechazado» con aviso', async () => {
  const w = world({ replies: [{ status: 503, body: {} }] });
  await w.f.start(ORDER);
  for (let i = 1; i < FULFILL_LIMITS.maxAttempts; i++) { w.tick(FULFILL_LIMITS.maxRetryMs); await w.f.sweep(); }
  const r = await w.row();
  assert.deepEqual([r.fulfillment_status, r.fulfillment_error, r.fulfillment_attempts], ['rechazado', 'BiuBox no respondió en 24 horas', 30]);
  assert.equal((await w.bells()).length, 1);
});

test('BiuBox lo rechaza (SKU inexistente) → «rechazado» con su motivo, aviso al cliente sin datos del comprador; «Reenviar» lo intenta de nuevo', async () => {
  const w = world({ replies: [{ status: 422, body: { error: 'invalid', message: 'El SKU SPT-PACK-004 no existe' } }, { status: 201, body: { number: 'W-CC50487C4F' } }] });
  assert.equal(await w.f.start(ORDER), 'rechazado');
  const r = await w.row();
  assert.deepEqual([r.fulfillment_status, r.fulfillment_error, r.status], ['rechazado', 'El SKU SPT-PACK-004 no existe', 'pagado']);
  const [n] = await w.bells();
  assert.deepEqual([n.user_id, n.type, n.title], ['cli', 'shop', 'El almacén no aceptó el pedido W-CC50487C4F']);
  assert.match(n.body, /El SKU SPT-PACK-004 no existe\. El pago sí entró/);
  for (const leak of ['Reforma', '5512345678', 'ana@example.com']) assert.equal(JSON.stringify(n).includes(leak), false, leak);
  assert.equal(await w.f.sweep(), 0);   // rechazado no se reintenta solo
  assert.equal(await w.f.retry('otro-proyecto', 'o-1'), null);
  assert.equal(await w.f.retry(P, 'o-1'), 'enviado');
  assert.equal(await w.f.retry(P, 'o-1'), null);   // ya no está rechazado
  assert.equal((await w.row()).fulfillment_status, 'enviado');
});

test('llave sin permiso (403) o BiuBox desconectado después de pagar → «rechazado» con motivo claro', async () => {
  const w = world({ replies: [{ status: 403, body: { error: 'permission_denied' } }] });
  await w.f.start(ORDER);
  assert.equal((await w.row()).fulfillment_error, 'La llave de BiuBox no tiene el permiso para crear pedidos');
  const v = world({ replies: [{ status: 503, body: {} }] });
  await v.f.start(ORDER);
  await v.db.from('forge_biubox_connections').delete().eq('project_id', P);
  v.tick(FULFILL_LIMITS.retryMs);
  await v.f.sweep();
  assert.deepEqual([(await v.row()).fulfillment_status, (await v.row()).fulfillment_error], ['rechazado', 'BiuBox ya no está conectado']);
});

test('TG2: un pedido «sin envío» no va al almacén aunque BiuBox esté conectado', async () => {
  let calls = 0;
  const f = makeShopFulfill({ db: { from() { throw new Error('no debe tocar la base'); } }, decryptAES256: (s) => s, fetchImpl: async () => { calls++; return { status: 201, json: async () => ({}) }; } });
  assert.equal(await f.start({ id: 'o1', project_id: 'p', delivery: 'ninguno' }), null);
  assert.equal(calls, 0);
});

// RT1: el enlace a la página de rastreo de BiuBox se pide justo después de crear el pedido y se guarda con él.
test('RT1: BiuBox acepta → se pide GET /orders/{número} y se guarda tracking_page_url (solo https)', async () => {
  const url = 'https://fulfillment.dev.biubox.io/pub/pedido/p1.prueba';
  const w = world({ tracking: { status: 200, body: { number: 'W-CC50487C4F', tracking_page_url: url } } });
  assert.equal(await w.f.start(ORDER), 'enviado');
  assert.equal(w.gets[0].url, 'https://api.dev.biubox.io/fulfillment/v1/orders/W-CC50487C4F');
  assert.equal(w.gets[0].headers['X-API-Key'], KEY);
  assert.equal((await w.row()).tracking_url, url);
  const bad = world({ tracking: { status: 200, body: { tracking_page_url: 'javascript:alert(1)' } } });
  await bad.f.start(ORDER);
  assert.equal((await bad.row()).tracking_url, null);
});

test('RT1: página apagada (null), BiuBox no contesta o responde error → el pedido queda «enviado» sin enlace', async () => {
  for (const tracking of [{ status: 200, body: { tracking_page_url: null } }, { throws: true }, { status: 500, body: {} }]) {
    const w = world({ tracking });
    assert.equal(await w.f.start(ORDER), 'enviado');
    const r = await w.row();
    assert.deepEqual([r.fulfillment_status, r.tracking_url], ['enviado', null]);
  }
});

test('RT1: sin envío o BiuBox rechaza → no se pide el enlace', async () => {
  const none = world();
  assert.equal(await none.f.start({ ...ORDER, delivery: 'ninguno' }), null);
  assert.equal(none.gets.length, 0);
  const rej = world({ replies: [{ status: 422, body: { message: 'SKU desconocido' } }] });
  assert.equal(await rej.f.start(ORDER), 'rechazado');
  assert.equal(rej.gets.length, 0);
});
