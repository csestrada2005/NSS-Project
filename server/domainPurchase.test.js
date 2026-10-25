import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeResult, searchDomains, purchaseDomain } from './domainPurchase.js';

const std = (name, cost, extra = {}) => ({ name, registrable: true, tier: 'standard', pricing: { currency: 'USD', registration_cost: String(cost), renewal_cost: String(cost) }, ...extra });

test('qué se puede comprar: standard, registrable y hasta el tope (15 USD)', () => {
  assert.equal(describeResult(std('a.com', '10.46')).buyable, true);
  assert.equal(describeResult(std('a.mx', '30.70')).buyable, false);
  assert.equal(describeResult(std('a.mx', '30.70')).reason, 'too_expensive');
  assert.equal(describeResult(std('a.com', '15.00')).buyable, true, 'el tope es inclusivo');
  assert.equal(describeResult(std('a.com', '10', { tier: 'premium' })).reason, 'premium');
  assert.deepEqual(describeResult({ name: 'a.net', registrable: false, reason: 'domain_unavailable' }).reason, 'domain_unavailable');
  assert.equal(describeResult(std('a.com', '10'), 8).buyable, false, 'tope configurable');
});

// Mundo falso de Cloudflare: zonas de la cuenta, check, registro (con estados) y polling.
function world({ zones = [], check = {}, registerStatus = 201, registerBody, states = ['succeeded'], zoneAppears = true } = {}) {
  const calls = [];
  const zs = [...zones];
  let polls = 0;
  const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const m = init.method ?? 'GET';
    calls.push(`${m} ${url.replace(/^https:\/\/api\.cloudflare\.com\/client\/v4/, '')}`);
    if (url.includes('/zones?name=')) {
      const name = decodeURIComponent(url.match(/name=([^&]+)/)[1]);
      return j(200, { result: zs.filter((z) => z.name === name) });
    }
    if (url.endsWith('/zones') && m === 'POST') { const z = { id: 'zn', name: JSON.parse(init.body).name, status: 'pending', name_servers: [] }; zs.push(z); return j(200, { result: z }); }
    if (url.endsWith('/registrar/domain-check')) {
      const names = JSON.parse(init.body).domains;
      return j(200, { result: { domains: names.map((n) => check[n] ?? std(n, 10.46)) } });
    }
    if (url.endsWith('/registrar/domain-search')) return j(200, { result: { domains: [] } });
    if (url.includes('/registrar/domain-search?')) return j(200, { result: { domains: [std('ana.com', 10.46), std('ana.mx', 30.7), std('ana.net', 11.86, { tier: 'premium' })] } });
    if (url.endsWith('/registrar/registrations') && m === 'POST') {
      if (registerStatus < 400 && zoneAppears) zs.push({ id: 'z-new', name: JSON.parse(init.body).domain_name, status: 'active', name_servers: ['a.ns', 'b.ns'] });
      return j(registerStatus, registerBody ?? { result: { state: registerStatus === 201 ? 'succeeded' : 'in_progress' } });
    }
    if (url.endsWith('/registration-status')) { const s = states[Math.min(polls, states.length - 1)]; polls += 1; return j(200, { result: { state: s } }); }
    throw new Error(`url inesperada ${m} ${url}`);
  };
  return { fetchImpl, calls, zs };
}
const base = { token: 'tok', accountId: 'acc', sleep: async () => {}, pollMs: 0 };
const registered = (w) => w.calls.filter((c) => c.startsWith('POST') && c.endsWith('/registrar/registrations'));

test('buscar: marca lo comprable y lo no; con un dominio completo lo comprueba aparte', async () => {
  const w = world();
  const r = await searchDomains({ ...base, q: 'Ana', fetchImpl: w.fetchImpl });
  assert.deepEqual(r.map((x) => [x.name, x.buyable, x.reason]), [['ana.com', true, null], ['ana.mx', false, 'too_expensive'], ['ana.net', false, 'premium']]);
  const full = await searchDomains({ ...base, q: 'ana.com.mx', fetchImpl: w.fetchImpl });
  assert.equal(full[0].name, 'ana.com.mx');
  await assert.rejects(searchDomains({ ...base, q: '  ', fetchImpl: w.fetchImpl }), (e) => e.code === 'BAD_QUERY');
});

test('compra feliz: se confirma con el nombre, se registra UNA vez y la zona queda en la cuenta', async () => {
  const w = world();
  const r = await purchaseDomain({ ...base, name: 'Mi-Prueba.com', confirm: 'mi-prueba.com', fetchImpl: w.fetchImpl });
  assert.deepEqual([r.domain, r.price, r.state, r.zone.id], ['mi-prueba.com', 10.46, 'succeeded', 'z-new']);
  assert.equal(registered(w).length, 1);
});

test('sin confirmación escrita (o distinta) NO se llama a registrar', async () => {
  const w = world();
  for (const confirm of ['', 'otro.com', undefined, 'mi-prueba.net']) {
    await assert.rejects(purchaseDomain({ ...base, name: 'mi-prueba.com', confirm, fetchImpl: w.fetchImpl }), (e) => e.code === 'CONFIRM_MISMATCH');
  }
  assert.deepEqual(w.calls, []);
});

test('premium, caro o no registrable: se rechaza ANTES de registrar', async () => {
  const w = world({ check: { 'caro.mx': std('caro.mx', 30.7), 'vip.com': std('vip.com', 9, { tier: 'premium' }), 'tomado.com': { name: 'tomado.com', registrable: false, reason: 'domain_unavailable' } } });
  await assert.rejects(purchaseDomain({ ...base, name: 'caro.mx', confirm: 'caro.mx', fetchImpl: w.fetchImpl }), (e) => e.code === 'NOT_BUYABLE' && e.reason === 'too_expensive' && e.price === 30.7);
  await assert.rejects(purchaseDomain({ ...base, name: 'vip.com', confirm: 'vip.com', fetchImpl: w.fetchImpl }), (e) => e.code === 'NOT_BUYABLE' && e.reason === 'premium');
  await assert.rejects(purchaseDomain({ ...base, name: 'tomado.com', confirm: 'tomado.com', fetchImpl: w.fetchImpl }), (e) => e.code === 'NOT_REGISTRABLE' && e.reason === 'domain_unavailable');
  assert.equal(registered(w).length, 0);
});

test('.uk/.us/.ca piden datos extra del registrante: se avisan sin intentar, y si Cloudflare lo pide en otra extensión se traduce', async () => {
  assert.equal(describeResult(std('ana.uk', '5.30')).buyable, false);
  assert.equal(describeResult(std('ana.uk', '5.30')).reason, 'needs_data');
  assert.equal(describeResult(std('ana.co.uk', '5.30')).reason, 'needs_data');
  const w = world();
  await assert.rejects(purchaseDomain({ ...base, name: 'ana.uk', confirm: 'ana.uk', fetchImpl: w.fetchImpl }), (e) => e.code === 'NOT_BUYABLE' && e.reason === 'needs_data');
  assert.equal(registered(w).length, 0);
  // una extensión que Wyrd no conocía y que Cloudflare rechaza por el mismo motivo
  const x = world({ registerStatus: 400, registerBody: { errors: [{ code: 10000, message: 'object at root is missing required properties: contact_extensions' }] } });
  await assert.rejects(purchaseDomain({ ...base, name: 'ana.xx', confirm: 'ana.xx', fetchImpl: x.fetchImpl }), (e) => e.code === 'EXTENSION_NEEDS_DATA' && /contact_extensions/.test(e.detail));
});

test('un dominio que ya está en la cuenta no se compra otra vez', async () => {
  const w = world({ zones: [{ id: 'z1', name: 'rawpaw.mx', status: 'active' }] });
  await assert.rejects(purchaseDomain({ ...base, name: 'rawpaw.mx', confirm: 'rawpaw.mx', fetchImpl: w.fetchImpl }), (e) => e.code === 'ALREADY_OWNED');
  assert.equal(registered(w).length, 0);
});

test('registro en curso: espera, y si termina bien sigue; si se queda a medias NO reintenta ni paga dos veces', async () => {
  const slow = world({ registerStatus: 202, states: ['in_progress', 'in_progress', 'succeeded'] });
  assert.equal((await purchaseDomain({ ...base, name: 'lento.com', confirm: 'lento.com', fetchImpl: slow.fetchImpl })).state, 'succeeded');
  assert.equal(registered(slow).length, 1);
  for (const s of ['action_required', 'failed', 'blocked']) {
    const w = world({ registerStatus: 202, states: [s] });
    await assert.rejects(purchaseDomain({ ...base, name: 'raro.com', confirm: 'raro.com', fetchImpl: w.fetchImpl }), (e) => e.code === 'NOT_COMPLETED' && e.state === s);
    assert.equal(registered(w).length, 1);
  }
  const stuck = world({ registerStatus: 202, states: ['in_progress'] });
  await assert.rejects(purchaseDomain({ ...base, name: 'eterno.com', confirm: 'eterno.com', pollTimes: 3, fetchImpl: stuck.fetchImpl }), (e) => e.code === 'NOT_COMPLETED' && e.state === 'in_progress');
  assert.equal(registered(stuck).length, 1);
});

test('si Cloudflare rechaza el registro (sin contacto o sin pago) lo dice con el mensaje, sin secretos', async () => {
  const w = world({ registerStatus: 400, registerBody: { errors: [{ message: 'no default registrant contact' }] } });
  await assert.rejects(purchaseDomain({ ...base, name: 'sincontacto.com', confirm: 'sincontacto.com', fetchImpl: w.fetchImpl }),
    (e) => e.code === 'REGISTER_FAILED' && e.detail === 'no default registrant contact' && !e.message.includes('tok'));
});

test('dos pedidos a la vez del mismo dominio: el segundo recibe BUSY y se registra una sola vez', async () => {
  const w = world();
  const [a, b] = await Promise.allSettled([
    purchaseDomain({ ...base, name: 'doble.com', confirm: 'doble.com', fetchImpl: w.fetchImpl }),
    purchaseDomain({ ...base, name: 'doble.com', confirm: 'doble.com', fetchImpl: w.fetchImpl }),
  ]);
  assert.deepEqual([a.status, b.status], ['fulfilled', 'rejected']);
  assert.equal(b.reason.code, 'BUSY');
  assert.equal(registered(w).length, 1);
});

test('si la zona no aparece sola tras comprar, se crea', async () => {
  const w = world({ zoneAppears: false });
  const r = await purchaseDomain({ ...base, name: 'sinzona.com', confirm: 'sinzona.com', fetchImpl: w.fetchImpl });
  assert.equal(r.zone.id, 'zn');
});
