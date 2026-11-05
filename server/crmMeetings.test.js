import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMeetingRequest, planConfirm, confirmationEmail } from './crmMeetings.js';
import { accessTokenFor, createMeetEvent, gmailRaw, sendGmail } from './googleConnector.js';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const ok = { topic: 'Revisar avance', proposedAt: '2026-12-03T16:00:00Z' };
const fake = (status, body) => async () => ({ ok: status < 400, json: async () => body });

test('valida la petición de junta', () => {
  assert.deepEqual(validateMeetingRequest(ok, NOW), { ok: true, topic: 'Revisar avance', proposedAt: '2026-12-03T16:00:00.000Z', durationMin: 30 });
  assert.equal(validateMeetingRequest({ ...ok, topic: 'ab' }, NOW).ok, false);
  assert.equal(validateMeetingRequest({ ...ok, proposedAt: 'nope' }, NOW).ok, false);
  assert.equal(validateMeetingRequest({ ...ok, proposedAt: '2026-12-01T12:10:00Z' }, NOW).ok, false);
  assert.equal(validateMeetingRequest({ ...ok, proposedAt: '2028-01-01T00:00:00Z' }, NOW).ok, false);
  assert.equal(validateMeetingRequest({ ...ok, durationMin: 99 }, NOW).ok, false);
  assert.equal(validateMeetingRequest(null, NOW).ok, false);
});

test('sólo una junta pendiente se confirma', () => {
  assert.deepEqual(planConfirm({ status: 'pending' }), { ok: true });
  for (const status of ['confirmed', 'confirming', 'cancelled']) assert.equal(planConfirm({ status }).status, 409);
  assert.equal(planConfirm(null).status, 404);
});

test('el correo escapa el texto del usuario', () => {
  const { html, subject } = confirmationEmail({ name: '<b>x</b>', topic: '<script>1</script>', proposedAt: '2026-12-03T16:00:00Z', durationMin: 30, meetUrl: 'https://meet.google.com/abc' });
  assert.ok(!html.includes('<script>') && !html.includes('<b>x</b>'));
  assert.match(subject, /Junta confirmada/);
});

test('accessTokenFor: ok, revocado, red', async () => {
  const a = { clientId: 'c', clientSecret: 's', refreshToken: 'r' };
  assert.deepEqual(await accessTokenFor({ ...a, fetchFn: fake(200, { access_token: 'tok' }) }), { ok: true, accessToken: 'tok' });
  assert.deepEqual(await accessTokenFor({ ...a, fetchFn: fake(400, { error: 'invalid_grant' }) }), { ok: false, revoked: true });
  assert.deepEqual(await accessTokenFor({ ...a, fetchFn: async () => { throw new Error('x'); } }), { ok: false, revoked: false });
});

test('createMeetEvent: manda Meet con requestId y falla limpio sin enlace', async () => {
  let sent;
  const spy = async (url, init) => { sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization }; return { ok: true, json: async () => ({ id: 'ev1', hangoutLink: 'https://meet.google.com/abc' }) }; };
  const out = await createMeetEvent({ fetchFn: spy, accessToken: 'tok', id: 'm1', summary: 'S', description: 'D', startIso: '2026-12-01T16:00:00Z', durationMin: 30, attendeeEmail: 'c@x.com' });
  assert.deepEqual(out, { ok: true, meetUrl: 'https://meet.google.com/abc', eventId: 'ev1' });
  assert.equal(sent.body.conferenceData.createRequest.requestId, 'm1');
  assert.equal(sent.body.end.dateTime, '2026-12-01T16:30:00.000Z');
  assert.match(sent.url, /sendUpdates=none/);
  assert.equal(sent.auth, 'Bearer tok');
  const base = { accessToken: 't', id: 'm', summary: 's', startIso: '2026-12-01T16:00:00Z', durationMin: 30 };
  assert.deepEqual(await createMeetEvent({ ...base, fetchFn: fake(200, { id: 'e' }) }), { ok: false });
  assert.deepEqual(await createMeetEvent({ ...base, fetchFn: fake(403, {}) }), { ok: false });
});

test('gmailRaw: sin inyección de encabezados y con acentos', async () => {
  const raw = Buffer.from(gmailRaw({ to: 'a@b.com\r\nBcc: evil@x.com', subject: 'Junta ñ\nBcc: z@z', html: '<p>hola</p>' }), 'base64url').toString();
  assert.ok(!raw.includes('\nBcc:'));
  assert.ok(raw.startsWith('To: a@b.com Bcc: evil@x.com\r\n'));
  assert.ok(raw.includes('Subject: =?UTF-8?B?'));
  assert.equal(await sendGmail({ fetchFn: fake(200, {}), accessToken: 't', to: 'a@b.com', subject: 's', html: 'h' }), true);
  assert.equal(await sendGmail({ fetchFn: fake(401, {}), accessToken: 't', to: 'a@b.com', subject: 's', html: 'h' }), false);
});
