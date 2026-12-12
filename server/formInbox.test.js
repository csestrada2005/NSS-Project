import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubmission, buildMail, fromHeader, createLimiter, sendFormMail, cleanName, FORM_LIMITS, formRecipient, cleanCc } from './formInbox.js';

test('envío normal: campos limpios y reply_to = correo del visitante', () => {
  const r = parseSubmission({ fields: { nombre: ' Ana ', correo: 'ana@x.com', mensaje: 'Hola', vacio: '  ' } });
  assert.equal(r.ok, true);
  assert.equal(r.trap, false);
  assert.equal(r.replyTo, 'ana@x.com');
  assert.deepEqual(r.fields.map((f) => f.label), ['nombre', 'correo', 'mensaje']);
});

test('sin correo válido no hay reply_to; un correo inválido no cuenta', () => {
  assert.equal(parseSubmission({ fields: { email: 'no-es-correo', msg: 'x' } }).replyTo, null);
});

test('campo trampa lleno: se acepta en silencio y no se envía nada', () => {
  const r = parseSubmission({ fields: { msg: 'spam' }, website: 'http://bots.example' });
  assert.deepEqual([r.ok, r.trap], [true, true]);
});

test('entradas inválidas', () => {
  for (const body of [null, {}, { fields: [] }, { fields: {} }, { fields: { a: '   ' } }, { fields: { a: { x: 1 } } }, { fields: { a: 'x'.repeat(FORM_LIMITS.maxValue + 1) } }]) {
    assert.equal(parseSubmission(body).ok, false);
  }
  const many = Object.fromEntries(Array.from({ length: FORM_LIMITS.maxFields + 1 }, (_, i) => [`k${i}`, 'v']));
  assert.equal(parseSubmission({ fields: many }).ok, false);
});

test('el HTML del correo escapa lo que escribe el visitante', () => {
  const { html } = buildMail({ siteName: 'Luna <b>', fields: [{ label: 'msg', value: '<script>alert(1)</script>' }] });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('remitente: contacto@ con el nombre del negocio, sin inyección de encabezados', () => {
  assert.equal(fromHeader('Panadería Luna'), '"Formulario de Panadería Luna" <contacto@nebustudio.com>');
  assert.equal(cleanName('Mal"\r\nBcc: x<y>'), 'Mal Bcc: xy');
  assert.ok(!fromHeader('a\r\nBcc: x@y.com').includes('\n'));
});

test('tope por ventana: el 6.º envío en una hora se frena y luego se libera', () => {
  let t = 0;
  const ok = createLimiter(5, 3600_000, () => t);
  for (let i = 0; i < 5; i++) assert.equal(ok('ip'), true);
  assert.equal(ok('ip'), false);
  assert.equal(ok('otra'), true);
  t = 3600_001;
  assert.equal(ok('ip'), true);
});

test('Resend: true sólo si aceptó; reply_to viaja; fallo de red = false', async () => {
  let sent;
  const good = async (url, init) => { sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization }; return { ok: true }; };
  assert.equal(await sendFormMail({ resendKey: 'k', to: 'dueno@x.com', siteName: 'Luna', fields: [{ label: 'a', value: 'b' }], replyTo: 'v@x.com', fetchImpl: good }), true);
  assert.equal(sent.body.reply_to, 'v@x.com');
  assert.deepEqual(sent.body.to, ['dueno@x.com']);
  assert.equal(await sendFormMail({ resendKey: 'k', to: 'd@x.com', siteName: 'L', fields: [], fetchImpl: async () => ({ ok: false, status: 422 }) }), false);
  assert.equal(await sendFormMail({ resendKey: 'k', to: 'd@x.com', siteName: 'L', fields: [], fetchImpl: async () => { throw new Error('red'); } }), false);
});

test('formRecipient: el destino guardado manda; sin él, el correo de la cuenta de Google conectada; nunca un valor inválido ni del visitante', () => {
  const g = { ok: true, ownerEmail: 'dueno@gmail.com' };
  assert.equal(formRecipient('yo@negocio.test', g), 'yo@negocio.test');
  assert.equal(formRecipient('', g), 'dueno@gmail.com');
  assert.equal(formRecipient(undefined, g), 'dueno@gmail.com');
  assert.equal(formRecipient(null, { ok: false }), null);                       // sin destino ni Google: no hay a dónde
  assert.equal(formRecipient(undefined, { ok: false, ownerEmail: 'x@y.test' }), null);   // Google no utilizable: no se usa su correo
  assert.equal(formRecipient('no-es-correo', g), 'dueno@gmail.com');            // un destino roto no se usa
  assert.equal(formRecipient(undefined, { ok: true, ownerEmail: 'roto' }), null);
});

test('CM2: correos extra limpios (máx. 2, sin repetir el destino) y el aviso con estilo Nebu', async () => {
  assert.deepEqual(cleanCc([' b@x.com ', '', 'A@x.com', 'b@X.com'], 'a@x.com'), ['b@x.com']);
  assert.equal(cleanCc(['b@x.com', 'c@x.com', 'd@x.com']), null);
  assert.equal(cleanCc(['no es correo']), null);
  assert.deepEqual(cleanCc(undefined), []);
  const m = buildMail({ siteName: 'Nebu', fields: [{ label: 'Área', value: 'Página' }], logo: 'https://app.x/logo.png' });
  assert.ok(m.html.includes('src="https://app.x/logo.png"') && m.html.includes('#F5F2EF') && m.html.includes('Hecho con Nebu Studio'));
  // Diseño A (2026-12-12): sin franja negra ni aviso de «responder»; el nombre de quien escribió va en el título.
  assert.ok(!m.html.includes('#0d0d0d') && !/respond/i.test(m.html));
  assert.match(buildMail({ siteName: 'Luna', fields: [{ label: 'Nombre', value: 'Ana' }, { label: 'Mensaje', value: 'hola' }] }).html, /Ana escribió en Luna/);
  assert.ok(!buildMail({ siteName: 'N', fields: [{ label: 'a', value: 'b' }], logo: 'javascript:x' }).html.includes('javascript:'));
  let sent;
  await sendFormMail({ resendKey: 'k', to: ['a@x.com', 'b@x.com'], siteName: 'N', fields: [{ label: 'a', value: 'b' }], fetchImpl: async (_u, o) => { sent = JSON.parse(o.body); return { ok: true }; } });
  assert.deepEqual(sent.to, ['a@x.com', 'b@x.com']);
});
