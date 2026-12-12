import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakeDb.js';
import { createCharge, startCheckout, handleStripeWebhook, validateChargeInput, normalizePeriod, monthLabel, toCents } from './crmCharges.js';

const NOW = new Date(2026, 10, 20, 12, 0, 0);
const G1 = '3f2b8c1e-9a4d-4e6f-8b1c-2d3e4f5a6b7c';
const GT = '11111111-2222-4333-8444-555555555555';
const GNOCLIENT = '99999999-2222-4333-8444-555555555555';
const SECRET = 'whsec_test';

const world = (extra = {}) => ({
  profiles: [
    { id: 'adm', role: 'admin', email: 'a@x' }, { id: 'fin', role: 'finanzas', email: 'f@x' }, { id: 'v1', role: 'vendedor', email: 'v@x' },
    { id: 'dev', role: 'dev', email: 'd@x' }, { id: 'c1', role: 'cliente', email: 'cliente@x.com' }, { id: 'c2', role: 'cliente', email: 'c2@x' },
  ],
  crm_groups: [{ id: G1, name: 'Sitio Luna', kind: 'project', deal_id: 'd1' }, { id: GT, name: 'General', kind: 'team', deal_id: null }, { id: GNOCLIENT, name: 'Sin cliente', kind: 'project', deal_id: 'd2' }],
  deals: [{ id: 'd1', title: 'Sitio Luna', user_id: 'v1', client_profile_id: 'c1' }, { id: 'd2', title: 'Sin cliente', user_id: 'v1', client_profile_id: null }],
  crm_group_members: [{ group_id: G1, profile_id: 'v1' }, { group_id: G1, profile_id: 'dev' }, { group_id: G1, profile_id: 'adm' }],
  payments: [], crm_charges: [], crm_payment_links: [], crm_stripe_events: [], notifications: [], crm_group_messages: [],
  ...extra,
});
const dbOf = (extra, opts = {}) => fakeDb(world(extra), { unique: {
  crm_charges: (row, rows) => row.kind === 'mensualidad' && rows.some((r) => r.kind === 'mensualidad' && r.group_id === row.group_id && r.period === row.period),
  crm_stripe_events: (row, rows) => rows.some((r) => r.event_id === row.event_id),
}, ...opts });

const fakeStripe = ({ failCreate = false } = {}) => {
  const calls = [];
  return {
    calls,
    checkout: { sessions: { create: async (args) => { calls.push(args); if (failCreate) throw new Error('boom'); return { id: 'cs_test_1', url: 'https://checkout.stripe.test/pay/cs_test_1' }; } } },
    webhooks: { constructEvent: (raw, sig, secret) => { if (sig !== 'good' || secret !== SECRET) throw new Error('No signatures found matching'); return JSON.parse(raw); } },
  };
};
const mensualidad = (o = {}) => ({ groupId: G1, kind: 'mensualidad', amount: 2500, period: '2026-11', ...o });

test('helpers: periodos, nombres de mes y centavos sin errores de punto flotante', () => {
  assert.equal(normalizePeriod('2026-11'), '2026-11-01');
  assert.equal(normalizePeriod('2026-11-01'), '2026-11-01');
  for (const bad of ['2026-13', '2026-00', '2026-11-15', 'noviembre', '', null, undefined, '26-11']) assert.equal(normalizePeriod(bad), null, String(bad));
  assert.equal(monthLabel('2026-11-01'), 'noviembre 2026');
  assert.equal(monthLabel('2027-01-01'), 'enero 2027');
  assert.equal(toCents(19.99), 1999);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents(2500), 250000);
});

test('validación: rechaza tipo, proyecto, montos y concepto inválidos; el único exige concepto; fecha límite por defecto a 7 días', () => {
  const bad = [
    [{ ...mensualidad(), kind: 'otro' }], [{ ...mensualidad(), groupId: 'abc' }], [{ ...mensualidad(), amount: 0 }], [{ ...mensualidad(), amount: -5 }],
    [{ ...mensualidad(), amount: 10.001 }], [{ ...mensualidad(), amount: 10_000_001 }], [{ ...mensualidad(), amount: 'x' }], [{ ...mensualidad(), period: 'nov' }],
    [{ groupId: G1, kind: 'unico', amount: 100, concept: '' }], [{ groupId: G1, kind: 'unico', amount: 100, concept: 'x'.repeat(201) }], [{ ...mensualidad(), dueDate: 'mañana' }],
  ];
  for (const [input] of bad) assert.equal(validateChargeInput(input, NOW).ok, false, JSON.stringify(input));
  const ok = validateChargeInput({ groupId: G1, kind: 'unico', amount: 1500.5, concept: '  Anticipo  ' }, NOW);
  assert.deepEqual([ok.ok, ok.value.concept, ok.value.amount, ok.value.dueDate], [true, 'Anticipo', 1500.5, '2026-11-27']);
  assert.equal(validateChargeInput(mensualidad(), NOW).value.period, '2026-11-01');
});

test('crear cobro: sólo admin y finanzas; vendedor, dev, cliente y desconocidos reciben 403 y no se crea nada', async () => {
  for (const userId of ['v1', 'dev', 'c1', 'nadie']) {
    const db = dbOf();
    const r = await createCharge({ db, userId, input: mensualidad(), now: NOW });
    assert.equal(r.status, 403, userId);
    assert.deepEqual([db._store.payments.length, db._store.crm_charges.length], [0, 0]);
  }
  for (const userId of ['adm', 'fin']) assert.equal((await createCharge({ db: dbOf(), userId, input: mensualidad(), now: NOW })).status, 201, userId);
});

test('crear mensualidad: el pago lleva las columnas de siempre, el cobro el mes, queda ligado al proyecto y el cliente recibe aviso', async () => {
  const db = dbOf();
  const r = await createCharge({ db, userId: 'fin', input: mensualidad(), now: NOW });
  assert.equal(r.status, 201);
  const [pay] = db._store.payments;
  assert.deepEqual([pay.user_id, pay.project_id, pay.recipient_profile_id, pay.amount, pay.status, pay.deal_id, pay.due_date], ['v1', null, 'c1', 2500, 'pending', 'd1', '2026-11-27']);
  assert.equal(pay.description, 'Mensualidad de noviembre 2026 — Sitio Luna');
  assert.match(pay.invoice_number, /^MEN-202611-3F2B8C$/);
  const [ch] = db._store.crm_charges;
  assert.deepEqual([ch.payment_id, ch.group_id, ch.deal_id, ch.kind, ch.period, ch.amount, ch.status, ch.created_by], [pay.id, G1, 'd1', 'mensualidad', '2026-11-01', 2500, 'pending', 'fin']);
  assert.deepEqual(db._store.crm_payment_links.map((l) => [l.payment_id, l.group_id]), [[pay.id, G1]]);
  assert.deepEqual(db._store.notifications.map((n) => [n.user_id, n.type]), [['c1', 'charge_created']]);
  assert.match(db._store.notifications[0].body, /\$2,500 MXN/);
});

test('crear pago único: usa el concepto y la fecha que se pidió', async () => {
  const db = dbOf();
  const r = await createCharge({ db, userId: 'adm', input: { groupId: G1, kind: 'unico', amount: 12500.5, concept: 'Anticipo 50%', dueDate: '2026-12-01' }, now: NOW });
  assert.equal(r.status, 201);
  assert.deepEqual([db._store.payments[0].description, db._store.payments[0].amount, db._store.payments[0].due_date, db._store.crm_charges[0].kind, db._store.crm_charges[0].period], ['Anticipo 50%', 12500.5, '2026-12-01', 'unico', null]);
  assert.equal((await createCharge({ db, userId: 'adm', input: { groupId: G1, kind: 'unico', amount: 100, concept: 'Otro extra' }, now: NOW })).status, 201);   // los únicos no chocan
});

test('la misma mensualidad dos veces: 409 y NO queda un pago huérfano; otro mes sí se puede', async () => {
  const db = dbOf();
  await createCharge({ db, userId: 'adm', input: mensualidad(), now: NOW });
  const again = await createCharge({ db, userId: 'adm', input: mensualidad(), now: NOW });
  assert.deepEqual([again.status, again.body.error], [409, 'DUPLICATE_MONTH']);
  assert.match(again.body.message, /noviembre 2026/);
  assert.deepEqual([db._store.payments.length, db._store.crm_charges.length, db._store.crm_payment_links.length], [1, 1, 1]);
  assert.equal((await createCharge({ db, userId: 'adm', input: mensualidad({ period: '2026-12' }), now: NOW })).status, 201);
});

test('crear cobro: proyecto inexistente, del equipo o sin cliente se rechazan sin crear nada', async () => {
  for (const [groupId, status] of [['aaaaaaaa-2222-4333-8444-555555555555', 404], [GT, 404], [GNOCLIENT, 409]]) {
    const db = dbOf();
    const r = await createCharge({ db, userId: 'adm', input: mensualidad({ groupId }), now: NOW });
    assert.equal(r.status, status, groupId);
    assert.equal(db._store.payments.length, 0);
  }
});

test('crear cobro: si falla guardar la liga al proyecto se deshace todo (no queda cobro a medias)', async () => {
  const db = dbOf({}, { failTables: ['crm_payment_links'] });
  const r = await createCharge({ db, userId: 'adm', input: mensualidad(), now: NOW });
  assert.equal(r.status, 500);
  assert.equal(db._store.payments.length, 0);
});

const chargeWorld = (over = {}) => ({
  payments: [{ id: 'p1', amount: 2500, status: 'pending', recipient_profile_id: 'c1' }],
  crm_charges: [{ id: 'ch1', payment_id: 'p1', group_id: G1, deal_id: 'd1', kind: 'mensualidad', period: '2026-11-01', concept: 'Mensualidad de noviembre 2026 — Sitio Luna', amount: 2500, status: 'pending' }],
  ...over,
});
const P1 = '3f2b8c1e-9a4d-4e6f-8b1c-2d3e4f5a6b01';
const chargeWorldUuid = (over = {}) => chargeWorld({ payments: [{ id: P1, amount: 2500, status: 'pending', recipient_profile_id: 'c1' }], crm_charges: [{ id: 'ch1', payment_id: P1, group_id: G1, deal_id: 'd1', kind: 'mensualidad', period: '2026-11-01', concept: 'Mensualidad de noviembre 2026 — Sitio Luna', amount: 2500, status: 'pending' }], ...over });

test('pagar: sin llaves dice «no configurado»; un id inválido o un pago que no es de CRM se rechazan', async () => {
  const db = dbOf(chargeWorldUuid());
  assert.deepEqual(await startCheckout({ db, stripe: null, userId: 'c1', paymentId: P1, appUrl: 'https://app' }).then((r) => [r.status, r.body.error]), [503, 'NOT_CONFIGURED']);
  assert.equal((await startCheckout({ db, stripe: fakeStripe(), userId: 'c1', paymentId: 'nope', appUrl: 'https://app' })).status, 400);
  assert.equal((await startCheckout({ db, stripe: fakeStripe(), userId: 'c1', paymentId: '3f2b8c1e-9a4d-4e6f-8b1c-2d3e4f5a6bff', appUrl: 'https://app' })).status, 404);
});

test('pagar: sólo el cliente dueño; uno ya pagado o con el monto cambiado se rechaza', async () => {
  const st = fakeStripe();
  assert.equal((await startCheckout({ db: dbOf(chargeWorldUuid()), stripe: st, userId: 'c2', paymentId: P1, appUrl: 'https://app' })).status, 403);
  assert.equal((await startCheckout({ db: dbOf(chargeWorldUuid()), stripe: st, userId: 'adm', paymentId: P1, appUrl: 'https://app' })).status, 403);   // ni el admin paga por el cliente
  const paid = chargeWorldUuid(); paid.crm_charges[0].status = 'paid';
  assert.equal((await startCheckout({ db: dbOf(paid), stripe: st, userId: 'c1', paymentId: P1, appUrl: 'https://app' })).body.error, 'ALREADY_PAID');
  const edited = chargeWorldUuid(); edited.payments[0].amount = 1;
  assert.equal((await startCheckout({ db: dbOf(edited), stripe: st, userId: 'c1', paymentId: P1, appUrl: 'https://app' })).body.error, 'AMOUNT_MISMATCH');
  assert.equal(st.calls.length, 0, 'nunca se abrió una sesión de pago');
});

test('pagar: la sesión de Stripe va en pesos, con el monto de la base (en centavos), los datos para encontrarla y el correo del cliente', async () => {
  const st = fakeStripe();
  const db = dbOf(chargeWorldUuid());
  const r = await startCheckout({ db, stripe: st, userId: 'c1', paymentId: P1, appUrl: 'https://app.test' });
  assert.deepEqual([r.status, r.body.url], [200, 'https://checkout.stripe.test/pay/cs_test_1']);
  const s = st.calls[0];
  assert.deepEqual([s.mode, s.line_items[0].price_data.currency, s.line_items[0].price_data.unit_amount, s.line_items[0].quantity], ['payment', 'mxn', 250000, 1]);
  assert.deepEqual([s.success_url, s.cancel_url, s.client_reference_id, s.customer_email], ['https://app.test/finance?paid=1', 'https://app.test/finance?canceled=1', 'ch1', 'cliente@x.com']);
  assert.deepEqual(s.metadata, { type: 'crm_charge', chargeId: 'ch1', paymentId: P1 });
  assert.deepEqual(s.payment_intent_data.metadata, s.metadata);
  assert.equal(db._store.crm_charges[0].stripe_session_id, 'cs_test_1');
});

test('pagar: si Stripe falla responde 502 con mensaje claro y no cambia nada', async () => {
  const db = dbOf(chargeWorldUuid());
  const r = await startCheckout({ db, stripe: fakeStripe({ failCreate: true }), userId: 'c1', paymentId: P1, appUrl: 'https://app' });
  assert.deepEqual([r.status, r.body.error], [502, 'STRIPE_ERROR']);
  assert.equal(db._store.crm_charges[0].stripe_session_id, undefined);
});

const evt = (o = {}) => ({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { payment_status: 'paid', currency: 'mxn', amount_total: 250000, payment_intent: 'pi_1', metadata: { type: 'crm_charge', chargeId: 'ch1', paymentId: P1 }, ...o } } });
const hook = (db, event, { signature = 'good', stripe = fakeStripe(), secret = SECRET } = {}) =>
  handleStripeWebhook({ db, stripe, secret, rawBody: JSON.stringify(event), signature, now: NOW });

test('webhook: firma inválida = 400 y no cambia nada; sin llaves = 503', async () => {
  const db = dbOf(chargeWorldUuid());
  assert.equal((await hook(db, evt(), { signature: 'falsa' })).status, 400);
  assert.equal((await hook(db, evt(), { stripe: null })).status, 503);
  assert.equal((await hook(db, evt(), { secret: '' })).status, 503);
  assert.deepEqual([db._store.crm_charges[0].status, db._store.payments[0].status, db._store.crm_stripe_events.length], ['pending', 'pending', 0]);
});

test('webhook: pago de otra cosa (compra de créditos de Wyrd, anticipo viejo) o de otro tipo de evento se ignora sin tocar nada', async () => {
  const db = dbOf(chargeWorldUuid());
  assert.equal((await hook(db, evt({ metadata: { userId: 'u', credits: '500' } }))).body.ignored, 'not-crm');
  assert.equal((await hook(db, evt({ metadata: { type: 'deposit', dealId: 'd1' } }))).body.ignored, 'not-crm');
  assert.equal((await hook(db, { id: 'evt_x', type: 'invoice.paid', data: { object: {} } })).body.ignored, 'invoice.paid');
  assert.deepEqual([db._store.crm_charges[0].status, db._store.crm_stripe_events.length, db._store.notifications.length], ['pending', 0, 0]);
});

test('webhook: pago exitoso marca cobro y pago, deja el mensaje en el grupo, avisa a todos UNA vez y anota el aviso de Stripe', async () => {
  const db = dbOf(chargeWorldUuid());
  const r = await hook(db, evt());
  assert.deepEqual([r.status, r.body.ok], [200, true]);
  const ch = db._store.crm_charges[0];
  assert.deepEqual([ch.status, ch.paid_at, ch.stripe_payment_intent], ['paid', NOW.toISOString(), 'pi_1']);
  assert.equal(db._store.payments[0].status, 'paid');
  assert.deepEqual(db._store.crm_group_messages.map((m) => [m.group_id, m.kind, m.author_id]), [[G1, 'system', null]]);
  assert.match(db._store.crm_group_messages[0].body, /Pago recibido: Mensualidad de noviembre 2026/);
  const who = db._store.notifications.filter((n) => n.type === 'charge_paid').map((n) => n.user_id).sort();
  assert.deepEqual(who, ['adm', 'c1', 'dev', 'fin', 'v1']);                     // admin, finanzas, vendedor, dev del proyecto y cliente, sin repetir al admin
  assert.deepEqual(db._store.crm_stripe_events.map((e) => e.event_id), ['evt_1']);
});

test('webhook: Stripe reintenta el MISMO aviso, o manda otro aviso del mismo pago: no se duplica nada', async () => {
  const db = dbOf(chargeWorldUuid());
  await hook(db, evt());
  const first = db._store.notifications.length;
  assert.equal((await hook(db, evt())).body.duplicate, true);                    // mismo id
  assert.equal((await hook(db, { ...evt(), id: 'evt_2' })).body.ok, true);        // otro id, el cobro ya estaba pagado
  assert.deepEqual([db._store.notifications.length, db._store.crm_group_messages.length], [first, 1]);
  assert.equal(db._store.crm_charges[0].paid_at, NOW.toISOString());
});

test('webhook: un pago todavía no cobrado (payment_status distinto de paid) no marca nada', async () => {
  const db = dbOf(chargeWorldUuid());
  assert.equal((await hook(db, evt({ payment_status: 'unpaid' }))).body.ignored, 'not-paid');
  assert.deepEqual([db._store.crm_charges[0].status, db._store.crm_stripe_events.length], ['pending', 0]);
});

test('webhook: monto o moneda distintos NO marcan pagado y avisan para resolverlo a mano', async () => {
  for (const wrong of [{ amount_total: 100 }, { currency: 'usd' }]) {
    const db = dbOf(chargeWorldUuid());
    assert.equal((await hook(db, evt(wrong))).body.ignored, 'mismatch');
    assert.deepEqual([db._store.crm_charges[0].status, db._store.payments[0].status], ['pending', 'pending']);
    assert.ok(db._store.notifications.some((n) => n.type === 'charge_mismatch' && n.user_id === 'adm'));
  }
});

test('webhook: un cobro que no existe se ignora con 200 (para que Stripe no reintente para siempre)', async () => {
  const db = dbOf(chargeWorldUuid());
  assert.equal((await hook(db, evt({ metadata: { type: 'crm_charge', chargeId: 'fantasma' } }))).body.ignored, 'unknown-charge');
});

test('webhook: si falla actualizar el pago responde 500 y NO anota el aviso; el reintento termina el trabajo sin duplicar avisos a la gente', async () => {
  const world1 = dbOf(chargeWorldUuid());
  const real = world1.from;
  let failPayments = true;
  const flaky = { ...world1, from: (t) => (t === 'payments' && failPayments ? fakeDb({}, { failTables: ['payments'] }).from('payments') : real(t)) };
  const first = await hook(flaky, evt());
  assert.equal(first.status, 500);
  assert.equal(world1._store.crm_stripe_events.length, 0);
  assert.equal(world1._store.crm_charges[0].status, 'paid');                    // el cobro sí se marcó…
  assert.equal(world1._store.payments[0].status, 'pending');                    // …y el pago quedó pendiente
  failPayments = false;
  const retry = await hook(flaky, evt());
  assert.deepEqual([retry.status, retry.body.ok], [200, true]);
  assert.equal(world1._store.payments[0].status, 'paid');                       // el reintento lo arregló
  assert.equal(world1._store.notifications.filter((n) => n.type === 'charge_paid').length, 5);   // y avisó (primera vez que el pago se marcó)
  assert.equal(world1._store.crm_stripe_events.length, 1);
});

// ── Con HTTP de verdad: el orden de los middlewares importa (el parser JSON global rompe la firma de Stripe) ──
import express from 'express';
import http from 'node:http';
import { registerCrmStripeWebhook } from './crmCharges.js';

async function post(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, method: 'POST', path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('webhook por HTTP: registrado ANTES del parser JSON recibe los bytes y la firma sí se verifica; el pago queda marcado', async () => {
  const db = dbOf(chargeWorldUuid());
  const app = express();
  let rawSeen;
  const stripe = { webhooks: { constructEvent: (raw, sig, secret) => { rawSeen = raw; if (sig !== 'good' || secret !== SECRET || !Buffer.isBuffer(raw)) throw new Error('bad sig'); return JSON.parse(raw.toString('utf8')); } } };
  registerCrmStripeWebhook(app, express, { getDb: () => db, getStripe: async () => stripe, getSecret: () => SECRET });
  app.use(express.json());                                         // como en server.js: el parser global va DESPUÉS
  const server = http.createServer(app).listen(0);
  const { port } = server.address();
  try {
    const ok = await post(port, '/api/crm/stripe/webhook', JSON.stringify(evt()), { 'stripe-signature': 'good' });
    assert.deepEqual([ok.status, ok.body.ok], [200, true]);
    assert.ok(Buffer.isBuffer(rawSeen));
    assert.equal(db._store.crm_charges[0].status, 'paid');
    const bad = await post(port, '/api/crm/stripe/webhook', JSON.stringify(evt()), { 'stripe-signature': 'falsa' });
    assert.equal(bad.status, 400);
  } finally { server.close(); }
});

test('webhook por HTTP: sin llaves responde 503 y si el servidor truena responde 500 sin colgarse', async () => {
  const app = express();
  registerCrmStripeWebhook(app, express, { getDb: () => dbOf(chargeWorldUuid()), getStripe: async () => null, getSecret: () => undefined });
  const crash = express();
  registerCrmStripeWebhook(crash, express, { getDb: () => { throw new Error('boom'); }, getStripe: async () => null, getSecret: () => SECRET });
  const s1 = http.createServer(app).listen(0);
  const s2 = http.createServer(crash).listen(0);
  try {
    assert.equal((await post(s1.address().port, '/api/crm/stripe/webhook', JSON.stringify(evt()), { 'stripe-signature': 'good' })).status, 503);
    assert.equal((await post(s2.address().port, '/api/crm/stripe/webhook', JSON.stringify(evt()), { 'stripe-signature': 'good' })).status, 500);
  } finally { s1.close(); s2.close(); }
});

test('pagar: el socio del cliente (crm_deal_partners) paga; el socio de OTRO proyecto no', async () => {
  const st = fakeStripe();
  const mine = chargeWorldUuid({ crm_deal_partners: [{ deal_id: 'd1', profile_id: 'socio' }] });
  assert.equal((await startCheckout({ db: dbOf(mine), stripe: st, userId: 'socio', paymentId: P1, appUrl: 'https://app' })).status, 200);
  const other = chargeWorldUuid({ crm_deal_partners: [{ deal_id: 'd2', profile_id: 'socio' }] });
  assert.equal((await startCheckout({ db: dbOf(other), stripe: st, userId: 'socio', paymentId: P1, appUrl: 'https://app' })).status, 403);
  assert.equal(st.calls.length, 1);
});
