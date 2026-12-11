// WNN2: correos al comprador con plantillas fijas (armador, topes, remitente y la ruta de pedido pagado).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { validateMailTemplate, renderSiteMail, MAIL_DEFAULTS, NO_BAND, sampleFor } from '../src/utils/siteMailTemplate.js';
import { createSiteMail, orderValues } from './siteMail.js';
import { registerPublico } from './routes/publico.js';
import { payFunctionCode, payConfigFromCode } from './sitePay.js';

const P = '11111111-1111-4111-8111-111111111111';
const ORDER = '22222222-2222-4222-8222-222222222222';

test('plantilla: una variable inventada se rechaza y dice cuál', () => {
  const r = validateMailTemplate({ event: 'order_paid', subject: 'Hola', body: 'Pedido {{pedido}} {{algo_inventado}}' });
  assert.equal(r.error, 'unknown_variable');
  assert.match(r.detail, /algo_inventado/);
  assert.equal(validateMailTemplate({ event: 'order_paid', subject: 'x', body: 'llave {{ sin cerrar' }).error, 'unknown_variable');
});

test('plantilla: topes de asunto y cuerpo, evento cerrado', () => {
  assert.equal(validateMailTemplate({ event: 'order_paid', subject: 'a'.repeat(121), body: 'x' }).error, 'subject');
  assert.equal(validateMailTemplate({ event: 'order_paid', subject: 'a\nb', body: 'x' }).error, 'subject');
  assert.equal(validateMailTemplate({ event: 'order_paid', subject: 'a', body: 'x'.repeat(2001) }).error, 'body');
  assert.equal(validateMailTemplate({ event: 'newsletter', subject: 'a', body: 'x' }).error, 'event');
  assert.ok(validateMailTemplate({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack }).template);
});

test('armado: un nombre con etiquetas llega como texto; el pie fijo siempre va', () => {
  const m = renderSiteMail({ subject: 'Hola {{nombre}}', body: 'Hola {{nombre}}, gracias.' }, { nombre: '<b>Ana</b><script>x</script>', negocio: 'Juul' });
  assert.ok(!m.html.includes('<b>Ana'));
  assert.ok(!m.html.includes('<script>'));
  assert.ok(m.html.includes('&lt;b&gt;Ana&lt;/b&gt;'));
  assert.ok(m.html.includes('Recibiste este correo por tu pedido o mensaje en Juul.'));
  assert.ok(m.text.endsWith('Recibiste este correo por tu pedido o mensaje en Juul.'));
  // sin nombre no queda «Hola ,»
  assert.ok(renderSiteMail({ subject: 's', body: 'Hola {{nombre}}, listo' }, { negocio: 'Juul' }).text.startsWith('Hola, listo'));
});

test('pie y muestra según el correo; «sin franja» deja la cabecera blanca y el botón oscuro', () => {
  const ack = renderSiteMail({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack, band: NO_BAND }, { ...sampleFor('form_ack'), negocio: 'Nebu' }, { label: 'Ir', url: 'https://x.com/' });
  assert.ok(ack.text.endsWith('Recibiste este correo porque nos escribiste en Nebu.'));
  assert.ok(ack.text.includes('Mensaje: Hola') && !ack.text.includes('Producto de ejemplo'));
  assert.ok(ack.html.includes('background:#ffffff;padding:16px 28px;border-bottom'));
  assert.ok(ack.html.includes('background:#111111;color:#ffffff'));
  assert.ok(renderSiteMail({ event: 'order_paid', subject: 's', body: 'b' }, { negocio: 'Juul' }).text.endsWith('por tu pedido en Juul.'));
  assert.ok(renderSiteMail({ event: 'booking_confirmed', subject: 's', body: 'b' }, { negocio: 'Juul' }).text.endsWith('por tu cita en Juul.'));
});

test('pedido: total y resumen salen del pedido', () => {
  const v = orderValues({ id: ORDER, total: 60, moneda: 'MXN', items: [{ name: 'Taza', qty: 2, cents: 3000 }], pagado_at: '2026-11-30T18:00:00Z' });
  assert.equal(v.total, '$60.00 MXN');
  assert.equal(v.pedido, '22222222');
  assert.equal(v.resumen, '2 × Taza — $30.00');
});

function fakeDb(rows = {}) {
  const saved = [];
  const q = (table) => {
    const filters = {};
    const b = {
      select: () => b, eq: (k, v) => { filters[k] = v; return b; }, neq: () => b,
      maybeSingle: async () => ({ data: typeof rows[table] === 'function' ? rows[table](filters) : rows[table] ?? null, error: null }),
      then: (ok) => ok({ data: [], error: null }),
      upsert: async (r) => { saved.push(r); return { error: null }; },
      update: () => ({ eq: () => ({ neq: async () => ({ error: null }) }) }),
    };
    return b;
  };
  return { from: q, saved };
}

function mailer({ rows = {}, gmail = async () => true, now = () => 1e12 } = {}) {
  const sent = [];
  const logs = [];
  const fetchImpl = async (url, init) => { sent.push({ via: 'resend', body: JSON.parse(init.body) }); return { ok: true, status: 200 }; };
  const sendGmail = async (a) => { const ok = await gmail(a); if (ok) sent.push({ via: 'gmail', body: a }); return ok; };
  const m = createSiteMail({ db: fakeDb(rows), resendKey: 'k', enabled: () => true, sendGmail, log: (x) => logs.push(x), now, fetchImpl });
  return { m, sent, logs };
}

test('acuse: apagado no sale; encendido sale UNO por hora a la misma persona', async () => {
  const off = mailer({ rows: { forge_site_mail_templates: { event: 'form_ack', ...MAIL_DEFAULTS.form_ack, band: '#111111', logo: '', enabled: false } } });
  assert.equal((await off.m.send({ projectId: P, event: 'form_ack', to: 'a@b.mx', values: { negocio: 'Juul' } })).reason, 'disabled');
  const on = mailer({ rows: { forge_site_mail_templates: { event: 'form_ack', ...MAIL_DEFAULTS.form_ack, band: '#111111', logo: '', enabled: true } } });
  const r = [];
  for (let i = 0; i < 3; i++) r.push((await on.m.send({ projectId: P, event: 'form_ack', to: 'A@b.mx', values: { negocio: 'Juul' } })).sent);
  assert.deepEqual(r, [true, false, false]);
  assert.equal(on.sent.length, 1);
  assert.ok(on.logs.some((l) => /tope por destinatario/.test(l) && !/a@b\.mx/i.test(l)));
});

test('pedido: hasta 5 por comprador por hora; tope de 200 por sitio al día', async () => {
  const { m } = mailer();
  const r = [];
  for (let i = 0; i < 6; i++) r.push((await m.send({ projectId: P, event: 'order_paid', to: 'c@d.mx', values: { negocio: 'Juul' } })).sent);
  assert.deepEqual(r, [true, true, true, true, true, false]);
  const day = mailer();
  let ok = 0;
  for (let i = 0; i < 205; i++) if ((await day.m.send({ projectId: P, event: 'order_paid', to: `p${i}@d.mx`, values: {} })).sent) ok++;
  assert.equal(ok, 200);
});

test('remitente: Gmail del sitio si acepta; si no, noreply con el nombre del negocio', async () => {
  const a = mailer();
  assert.equal((await a.m.send({ projectId: P, event: 'order_paid', to: 'c@d.mx', google: { ok: true, accessToken: 't' }, values: { negocio: 'Juul' } })).via, 'gmail');
  const b = mailer({ gmail: async () => false });
  const r = await b.m.send({ projectId: P, event: 'order_paid', to: 'c@d.mx', google: { ok: true, accessToken: 't' }, replyTo: 'dueno@x.mx', values: { negocio: 'Juul "<x>"' } });
  assert.equal(r.via, 'resend');
  assert.equal(b.sent[0].body.from, '"Juul x" <noreply@nebustudio.com>');
  assert.equal(b.sent[0].body.reply_to, 'dueno@x.mx');
});

test('función de cobro: lleva la dirección del aviso y solo avisa quien pasó el pedido a pagado', () => {
  const code = payFunctionCode({ provider: 'mercadopago', secret: 'MERCADOPAGO_ACCESS_TOKEN', table: 't', idColumn: 'id', nameColumn: 'n', priceColumn: 'p', notify: 'https://w.app/api/public/site/x/order-paid' });
  assert.equal(payConfigFromCode(code).notify, 'https://w.app/api/public/site/x/order-paid');
  assert.match(code, /\.eq\('estado', 'pendiente'\)\.select\('id'\)/);
  assert.match(code, /if \(flipped\?\.length && CONFIG\.notify\)/);
});

async function withServer(deps, fn) {
  const app = express();
  app.use(express.json());
  registerPublico(app, { RESEND_API_KEY: 'k', decryptAES256: () => '', googleClientId: () => '', googleConfigured: () => false, logSitio: () => {}, siteGoogleCandidates: async () => [], ...deps });
  const srv = app.listen(0);
  try { await fn(`http://127.0.0.1:${srv.address().port}`); } finally { srv.close(); }
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('ruta de pedido pagado: relee el pedido, un correo por pedido, nada del cuerpo llega al correo', async () => {
  const sends = [];
  const sqls = [];
  const siteMail = { on: () => true, send: async (a) => { sends.push(a); return { sent: true }; } };
  const paidAt = new Date().toISOString();
  const siteSql = async (pid, sql) => { sqls.push(sql); return { data: [{ id: ORDER, total: 60, moneda: 'MXN', items: [{ name: 'Taza', qty: 1, cents: 6000 }], estado: 'pagado', pagado_at: paidAt, email: 'comprador@x.mx', nombre: '' }] }; };
  await withServer({ siteMail, siteSql, supabaseAdmin: fakeDb({ forge_projects: { name: 'Juul' }, forge_form_destinations: { email: 'dueno@x.mx' } }) }, async (base) => {
    assert.equal((await post(`${base}/api/public/site/${P}/order-paid`, { order_id: "x' or 1=1--" })).status, 400);
    assert.equal((await post(`${base}/api/public/site/${P}/order-paid`, { order_id: ORDER, to: 'otro@spam.com', total: 1 })).status, 200);
    assert.equal((await post(`${base}/api/public/site/${P}/order-paid`, { order_id: ORDER })).status, 200);
  });
  assert.equal(sends.length, 1);
  assert.equal(sends[0].to, 'comprador@x.mx');
  assert.equal(sends[0].values.total, '$60.00 MXN');
  assert.equal(sends[0].replyTo, 'dueno@x.mx');
  assert.equal(sqls.length, 1);
});

test('ruta de pedido pagado: pedido pendiente o pagado hace rato no manda nada; bandera apagada = 404', async () => {
  const sends = [];
  const siteMail = { on: () => true, send: async (a) => { sends.push(a); return { sent: true }; } };
  let row = { id: ORDER, estado: 'pendiente', pagado_at: null };
  await withServer({ siteMail, siteSql: async () => ({ data: [row] }), supabaseAdmin: fakeDb() }, async (base) => {
    assert.equal((await post(`${base}/api/public/site/${P}/order-paid`, { order_id: ORDER })).status, 409);
    row = { id: ORDER, estado: 'pagado', pagado_at: new Date(Date.now() - 3600_000).toISOString() };
    assert.equal((await post(`${base}/api/public/site/${P}/order-paid`, { order_id: ORDER })).status, 409);
  });
  assert.equal(sends.length, 0);
  await withServer({ siteMail: { on: () => false }, siteSql: async () => ({ data: [] }), supabaseAdmin: fakeDb() }, async (base) => {
    assert.equal((await post(`${base}/api/public/site/${P}/order-paid`, { order_id: ORDER })).status, 404);
  });
});

test('editor: mail_template solo con la bandera; el texto lista lo que ya existe y prohíbe el texto libre', async () => {
  const { buildTools, mailSystemText, systemPrompt } = await import('./staticEdit.js');
  assert.ok(!buildTools({}).some((t) => t.name === 'mail_template'));
  const t = buildTools({ mailOn: true }).find((x) => x.name === 'mail_template');
  assert.deepEqual(t.input_schema.properties.event.enum, ['order_paid', 'form_ack', 'booking_confirmed']);
  assert.ok(t.input_schema.required.includes('doing'));
  const txt = mailSystemText([{ event: 'form_ack', subject: 'Gracias', enabled: false }]);
  assert.match(txt, /form_ack \(OFF\): subject "Gracias"/);
  assert.match(txt, /Never replace an existing template unless the owner asked/);
  assert.match(txt, /Free-text e-mails .* do not exist/);
  assert.match(systemPrompt(false, { dbOn: true, services: { mailOn: true } }), /buyers DO exist/);
  assert.doesNotMatch(systemPrompt(false, { dbOn: true, services: {} }), /buyers DO exist/);
});

test('editor: account_email solo con el correo de cuentas; respeta lo editado por el dueño', async () => {
  const { buildTools, accountMailText } = await import('./staticEdit.js');
  assert.ok(!buildTools({}).some((t) => t.name === 'account_email'));
  const t = buildTools({ accountMailOn: true }).find((x) => x.name === 'account_email');
  assert.deepEqual(t.input_schema.properties.kind.enum, ['confirmation', 'recovery']);
  const txt = accountMailText({ confirmation: { subject: 'Confirma', factory: true, design: {} }, recovery: { subject: 'Mío', factory: false, design: {} } });
  assert.match(txt, /confirmation: Wyrd default/);
  assert.match(txt, /recovery: EDITED by the owner/);
  assert.match(accountMailText(null), /accounts are OFF/);
});
