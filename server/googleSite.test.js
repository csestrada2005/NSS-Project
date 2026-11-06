import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBooking, parseUpload, visitorBookingMail, formRow, appendRow, createSheet, createFolder, uploadFile, SITE_LIMITS } from './googleSite.js';
import { gmailRaw } from './googleConnector.js';

const NOW = Date.parse('2026-11-10T12:00:00Z');
const good = { name: 'Ana', email: 'ana@example.com', topic: 'Hola', startIso: '2026-11-12T16:00:00Z', durationMin: 30 };

test('agenda: acepta lo válido y rechaza fecha pasada, correo malo y duración rara', () => {
  assert.equal(parseBooking(good, NOW).ok, true);
  assert.equal(parseBooking({ ...good, startIso: '2026-11-10T12:10:00Z' }, NOW).ok, false);
  assert.equal(parseBooking({ ...good, startIso: '2027-12-01T10:00:00Z' }, NOW).ok, false);
  assert.equal(parseBooking({ ...good, email: 'x@y' }, NOW).ok, false);
  assert.equal(parseBooking({ ...good, durationMin: 7 }, NOW).ok, false);
  assert.equal(parseBooking({ ...good, name: '  ' }, NOW).ok, false);
});

test('agenda: el campo trampa parece éxito y no hace nada; el nombre pierde saltos de línea', () => {
  assert.equal(parseBooking({ ...good, website: 'x' }, NOW).trap, true);
  assert.equal(parseBooking({ ...good, name: 'Ana\r\nBcc: a@b.co' }, NOW).name, 'Ana Bcc: a@b.co');
});

test('correo de confirmación: texto fijo, lo del visitante escapado', () => {
  const m = visitorBookingMail({ siteName: 'Mi Sitio', ownerName: 'Luz', name: '<b>Ana</b>', startIso: good.startIso, durationMin: 30, meetUrl: 'https://meet.google.com/abc' });
  assert.ok(m.html.includes('&lt;b&gt;Ana&lt;/b&gt;'));
  assert.ok(!m.html.includes('<b>Ana</b>'));
  assert.ok(m.html.includes('https://meet.google.com/abc'));
});

test('archivos: sólo tipos permitidos, base64 válido y tope de tamaño', () => {
  const ok = parseUpload({ mimeType: 'application/pdf', data: Buffer.from('hola').toString('base64') });
  assert.equal(ok.ok, true);
  assert.equal(ok.ext, 'pdf');
  assert.equal(parseUpload({ mimeType: 'text/html', data: 'aG9sYQ==' }).ok, false);
  assert.equal(parseUpload({ mimeType: 'application/pdf', data: 'no es base64!' }).ok, false);
  assert.equal(parseUpload({ mimeType: 'application/pdf', data: Buffer.alloc(SITE_LIMITS.maxUploadBytes + 1).toString('base64') }).ok, false);
});

test('Hojas: una celda que parece fórmula se neutraliza', async () => {
  let sent;
  const fetchFn = async (_u, init) => { sent = JSON.parse(init.body); return { ok: true }; };
  assert.equal(await appendRow({ fetchFn, accessToken: 't', spreadsheetId: 'S', row: ['=HYPERLINK("x")', 'ok', 3] }), true);
  assert.deepEqual(sent.values[0], ['\'=HYPERLINK("x")', 'ok', 3]);
});

test('Google responde mal: cada llamada dice false/null, nunca lanza', async () => {
  const bad = async () => ({ ok: false, json: async () => ({}) });
  const boom = async () => { throw new Error('red'); };
  for (const fetchFn of [bad, boom]) {
    assert.equal(await createSheet({ fetchFn, accessToken: 't', title: 'x', headers: ['a'] }), null);
    assert.equal(await createFolder({ fetchFn, accessToken: 't', name: 'x' }), null);
    assert.equal(await uploadFile({ fetchFn, accessToken: 't', folderId: 'F', name: 'a.pdf', mime: 'application/pdf', bytes: Buffer.from('a') }), false);
    assert.equal(await appendRow({ fetchFn, accessToken: 't', spreadsheetId: 'S', row: ['a'] }), false);
  }
});

test('Drive: el archivo va a la carpeta del proyecto con el nombre que pone Wyrd', async () => {
  let init;
  await uploadFile({ fetchFn: async (_u, i) => { init = i; return { ok: true }; }, accessToken: 't', folderId: 'F1', name: 'archivo.pdf', mime: 'application/pdf', bytes: Buffer.from('xyz') });
  const body = init.body.toString();
  assert.ok(body.includes('"parents":["F1"]') && body.includes('"name":"archivo.pdf"') && body.includes('xyz'));
});

test('Gmail: Reply-To se agrega sin dejar inyectar otro encabezado', () => {
  const raw = Buffer.from(gmailRaw({ to: 'a@b.co', subject: 's', html: 'h', replyTo: 'v@x.co\r\nBcc: z@z.co' }), 'base64url').toString();
  assert.ok(raw.includes('Reply-To: v@x.co Bcc: z@z.co'));
  assert.ok(!/\r\nBcc:/.test(raw));
});

test('formRow: primera columna es la hora y el resto «etiqueta: valor»', () => {
  const r = formRow([{ label: 'nombre', value: 'Ana' }]);
  assert.equal(r[1], 'nombre: Ana');
});
