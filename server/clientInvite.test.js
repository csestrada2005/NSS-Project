import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planClientInvite, inviteEmail } from './clientInvite.js';

const project = { id: 'p1', client_profile_id: null };

test('correo nuevo → invitación; correo de un cliente existente → enlace de acceso', () => {
  assert.deepEqual(planClientInvite({ email: ' Ana@Gmail.com ', projectId: 'p1' }, null, project), { ok: true, email: 'ana@gmail.com', linkType: 'invite' });
  const r = planClientInvite({ email: 'ana@gmail.com', projectId: 'p1' }, { id: 'u1', role: 'cliente' }, project);
  assert.equal(r.linkType, 'magiclink');
});

test('nunca convierte en cliente a alguien del equipo', () => {
  for (const role of ['admin', 'dev', 'vendedor', 'finanzas']) {
    assert.equal(planClientInvite({ email: 'a@nebustudio.com', projectId: 'p1' }, { id: 'u1', role }, project).status, 409, role);
  }
});

test('correo inválido, proyecto ausente o ya asignado a otro cliente → error; el mismo cliente puede reinvitarse', () => {
  assert.equal(planClientInvite({ email: 'nope', projectId: 'p1' }, null, project).status, 400);
  assert.equal(planClientInvite({ email: 'a@b.co', projectId: '' }, null, project).status, 400);
  assert.equal(planClientInvite({ email: 'a@b.co', projectId: 'p1' }, null, null).status, 404);
  const taken = { id: 'p1', client_profile_id: 'other' };
  assert.equal(planClientInvite({ email: 'a@b.co', projectId: 'p1' }, null, taken).status, 409);
  assert.equal(planClientInvite({ email: 'a@b.co', projectId: 'p1' }, { id: 'other', role: 'cliente' }, taken).ok, true);
});

test('el correo escapa nombre y proyecto', () => {
  const { html, subject } = inviteEmail({ name: '<script>x</script>', projectName: 'A & B', link: 'https://x.test/?a=1&b="2"' });
  assert.equal(html.includes('<script>'), false);
  assert.match(html, /A &amp; B/);
  assert.match(html, /&quot;2&quot;/);
  assert.match(subject, /A & B/);
});
