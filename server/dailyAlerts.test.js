import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakeDb.js';
import { runDailyAlerts, planAlerts, dailyEmail } from './dailyAlerts.js';
import { mexicoClock } from './clock.js';

const NOW = new Date(Date.UTC(2026, 10, 20, 14, 30));            // 8:30 en Ciudad de México
const ago = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const inDays = (n) => new Date(NOW.getTime() + n * 86_400_000).toISOString().slice(0, 10);
const same = (n, rows) => rows.some((r) => r.day === n.day && r.user_id === n.user_id && r.key === n.key);

const world = (extra = {}) => ({
  profiles: [
    { id: 'a1', full_name: 'Ada', email: 'ada@x', role: 'admin', last_seen: ago(0), pending_role: null },
    { id: 'v1', full_name: 'Vera', email: 'vera@x', role: 'vendedor', last_seen: ago(1), pending_role: null },
    { id: 'v2', full_name: 'Vic', email: 'vic@x', role: 'vendedor', last_seen: ago(1), pending_role: null },
    { id: 'd1', full_name: 'Dani', email: 'dani@x', role: 'dev', last_seen: ago(1), pending_role: null },
    { id: 'f1', full_name: 'Fer', email: 'fer@x', role: 'finanzas', last_seen: ago(1), pending_role: null },
    { id: 'c1', full_name: 'Cli', email: 'cli@x', role: 'cliente', last_seen: null, pending_role: null },
  ],
  contacts: [
    { id: 'l1', name: 'Taller Ruiz', status: 'new', created_at: ago(9), claimed_at: ago(5), owner_id: 'v1', in_pool: false, type: 'lead' },
    { id: 'l2', name: 'Café Sol', status: 'new', created_at: ago(9), claimed_at: ago(1), owner_id: 'v2', in_pool: false, type: 'lead' },
    { id: 'l3', name: 'Lead de Vic', status: 'new', created_at: ago(9), claimed_at: ago(6), owner_id: 'v2', in_pool: false, type: 'lead' },
  ],
  deals: [
    { id: 'dw', title: 'Sitio Luna', value: 25000, stage: 'closed_won', monthly_amount: 2500, deadline: null, closed_at: ago(40), created_at: ago(60), user_id: 'v1' },
    { id: 'do', title: 'Sitio Sol', value: 8000, stage: 'proposal', monthly_amount: null, deadline: inDays(2), closed_at: null, created_at: ago(3), user_id: 'v1' },
  ],
  crm_groups: [{ id: 'g1', name: 'Sitio Luna', deal_id: 'dw', kind: 'project' }],
  crm_group_members: [{ group_id: 'g1', profile_id: 'v1' }, { group_id: 'g1', profile_id: 'd1' }],
  payments: [{ id: 'p3', amount: 2500, status: 'overdue', created_at: ago(20), due_date: '2026-11-01', description: 'Mensualidad Luna' }],
  crm_change_requests: [{ id: 'r1', group_id: 'g1', created_at: ago(3) }],
  crm_project_updates: [{ group_id: 'g1', created_at: ago(10) }],
  crm_tasks: [{ id: 't1', title: 'Subir logo', due_date: '2026-11-10', assigned_to: 'd1', status: 'pendiente' }],
  ...extra,
});
const setup = (extra, opts) => {
  const db = fakeDb(world(extra), { unique: { crm_alert_log: same }, ...opts });
  const sent = [];
  return { db, sent, sendMail: async (m) => { sent.push(m); }, notes: (uid) => db._store.notifications?.filter((n) => n.user_id === uid) ?? [] };
};
const titles = (list) => list.map((n) => n.title);

test('reparto: cada quien recibe lo suyo; el vendedor no ve leads de otro ni dinero; finanzas ve el pago; el admin recibe el resumen', async () => {
  const { db, sendMail, notes } = setup();
  const out = await runDailyAlerts({ db, sendMail, now: NOW, force: true });
  assert.deepEqual(out.errors, []);
  assert.deepEqual(titles(notes('v1')).sort(), ['Lead sin tocar: Taller Ruiz', 'Sitio Luna: el cliente pidió un cambio hace 3 días y nadie ha respondido', 'Sitio Sol: la fecha límite es en 2 día(s)']);   // incluye el pedido del cliente: es la vendedora del proyecto
  assert.ok(!titles(notes('v1')).some((t) => /Café Sol|Lead de Vic|Pago vencido/.test(t)), 'v1 no recibe leads de otro ni pagos');
  assert.deepEqual(titles(notes('v2')), ['Lead sin tocar: Lead de Vic']);            // l2 se tomó ayer: aún no
  assert.ok(titles(notes('d1')).some((t) => /Pendiente vencido: Subir logo/.test(t)));
  assert.ok(titles(notes('d1')).some((t) => /pidió un cambio/.test(t)));
  assert.deepEqual(titles(notes('f1')).sort(), ['Pago vencido: Mensualidad Luna ($2,500)', 'Sitio Luna: falta generar la mensualidad de noviembre 2026']);
  assert.equal(notes('c1').length, 0, 'el cliente nunca recibe alertas');
  assert.equal(notes('a1').length, 1);
  assert.match(notes('a1')[0].title, /^Resumen diario del CRM: \d+ alertas$/);
});

test('correo: uno por persona; el dinero sólo llega a admin y finanzas', async () => {
  const { db, sent, sendMail } = setup();
  await runDailyAlerts({ db, sendMail, now: NOW, force: true });
  assert.deepEqual(sent.map((m) => m.to).sort(), ['ada@x', 'dani@x', 'fer@x', 'vera@x', 'vic@x']);
  const mailOf = (to) => sent.find((m) => m.to === to);
  assert.match(mailOf('fer@x').html, /\$2,500/);
  assert.match(mailOf('ada@x').html, /\$2,500/);
  for (const to of ['vera@x', 'vic@x', 'dani@x']) assert.doesNotMatch(mailOf(to).html, /Pago vencido|\$2,500/, `${to} no ve dinero ajeno`);
  assert.match(mailOf('vera@x').subject, /^Tienes 3 alertas/);
  assert.match(mailOf('ada@x').subject, /^Resumen del equipo/);
});

test('forzar dos veces el mismo día no duplica notificaciones ni correos', async () => {
  const { db, sent, sendMail } = setup();
  const a = await runDailyAlerts({ db, sendMail, now: NOW, force: true });
  const total = db._store.notifications.length;
  const b = await runDailyAlerts({ db, sendMail, now: NOW, force: true });
  assert.ok(a.notifications > 0 && a.emails === 5);
  assert.deepEqual([b.notifications, b.emails], [0, 0]);
  assert.equal(db._store.notifications.length, total);
  assert.equal(sent.length, 5);
  const next = await runDailyAlerts({ db, sendMail, now: new Date(NOW.getTime() + 86_400_000), force: true });   // al día siguiente se repite
  assert.ok(next.notifications > 0 && next.emails === 5);
});

test('apagar el correo diario: sólo notificación', async () => {
  const { db, sent, sendMail, notes } = setup();
  db._store.profiles.find((p) => p.id === 'v1').crm_daily_email = false;
  await runDailyAlerts({ db, sendMail, now: NOW, force: true });
  assert.ok(!sent.some((m) => m.to === 'vera@x'));
  assert.equal(notes('v1').length, 3);
  assert.ok(sent.some((m) => m.to === 'vic@x'));
});

test('si el correo falla, no queda marcado como enviado: el siguiente intento lo manda', async () => {
  const { db, sent, sendMail } = setup();
  let fail = true;
  const flaky = async (m) => { if (fail) throw new Error('Resend HTTP 500'); return sendMail(m); };
  const a = await runDailyAlerts({ db, sendMail: flaky, now: NOW, force: true });
  assert.equal(a.emails, 0);
  assert.ok(a.errors.length >= 5);
  fail = false;
  const b = await runDailyAlerts({ db, sendMail: flaky, now: NOW, force: true });
  assert.equal(b.emails, 5);
  assert.equal(b.notifications, 0);                                                   // las notificaciones ya estaban
  assert.equal(sent.length, 5);
});

test('programada: antes de las 8 no hace nada; después corre una vez y marca el día; con un fallo no marca', async () => {
  const { db, sendMail } = setup();
  const early = await runDailyAlerts({ db, sendMail, now: new Date(Date.UTC(2026, 10, 20, 13, 59)) });   // 7:59 CDMX
  assert.deepEqual(early, { skipped: 'early' });
  const first = await runDailyAlerts({ db, sendMail, now: NOW });
  assert.ok(first.notifications > 0);
  assert.deepEqual(await runDailyAlerts({ db, sendMail, now: NOW }), { skipped: 'done' });
  const bad = setup();
  const failed = await runDailyAlerts({ db: bad.db, sendMail: async () => { throw new Error('x'); }, now: NOW });
  assert.ok(failed.errors.length);
  assert.notDeepEqual(await runDailyAlerts({ db: bad.db, sendMail: bad.sendMail, now: NOW }), { skipped: 'done' });
});

test('sin llave de correo (sendMail nulo): sólo notificaciones; sin la tabla de registro: avisa y no escribe nada', async () => {
  const { db } = setup();
  const out = await runDailyAlerts({ db, sendMail: null, now: NOW, force: true });
  assert.equal(out.emails, 0);
  assert.ok(out.notifications > 0);
  const broken = setup({}, { failTables: ['crm_alert_log'] });
  const r = await runDailyAlerts({ db: broken.db, sendMail: broken.sendMail, now: NOW });
  assert.match(r.error, /migración/);
  assert.equal(broken.db._store.notifications, undefined);
});

test('sin nada que avisar no hay correo ni resumen', async () => {
  const { db, sent, sendMail } = setup({ contacts: [], deals: [], payments: [], crm_change_requests: [], crm_tasks: [], crm_groups: [], crm_group_members: [] });
  const out = await runDailyAlerts({ db, sendMail, now: NOW, force: true });
  assert.deepEqual([out.alerts, out.notifications, out.emails, sent.length], [0, 0, 0, 0]);
});

test('planAlerts: un cliente o alguien fuera del equipo nunca entra; dinero a un vendedor se descarta', () => {
  const data = { people: [{ id: 'v1', role: 'vendedor' }, { id: 'f1', role: 'finanzas' }], tasks: [{ id: 't', assignee_id: 'c1' }], leads: [], openDeals: [], projects: [], changeRequests: [] };
  const plan = planAlerts(data, [{ key: 'task_overdue:t', ref: { id: 't' }, title: 'x', detail: '' }, { key: 'payment_late:p', ref: { id: 'p' }, title: 'y', detail: '' }]);
  assert.deepEqual([...plan.perUser.keys()], ['f1']);
});

test('correo: escapa el texto y recorta la lista larga', () => {
  const items = Array.from({ length: 45 }, (_, i) => ({ title: `<b>${i}</b>`, detail: 'd' }));
  const { html } = dailyEmail({ name: 'A<script>', items, base: 'https://x.test' });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Y 5 más/);
});

test('mexicoClock: la hora es la de Ciudad de México', () => {
  assert.deepEqual(mexicoClock(new Date(Date.UTC(2026, 10, 20, 14, 0))), { day: '2026-11-20', hour: 8 });
  assert.deepEqual(mexicoClock(new Date(Date.UTC(2026, 10, 21, 5, 30))), { day: '2026-11-20', hour: 23 });
});
