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

test('los correos llevan el búho en tinta (logo público) del marco papel y tinta', async () => {
  const { proposalEmail } = await import('./crmProposals.js');
  const inv = inviteEmail({ name: 'Ana', projectName: 'Luna', link: 'https://x.test/' }).html;
  const prop = proposalEmail({ proposal: { promo_monthly: 25000, list_monthly: 30000, client_company: 'Luna', valid_days: 5, components: {} }, preparedBy: 'V', sentOn: '2026-11-05', validUntil: '2026-11-12' }).html;
  for (const html of [inv, prop]) assert.match(html, /<img src="https:\/\/[^"]+\/email-owl\.png"/);
});

test('deal ganado: invita (nuevo → invite, cliente existente → magiclink); sólo closed_won; un deal con otro cliente se rechaza', async () => {
  const { planDealInvite } = await import('./clientInvite.js');
  const won = { id: 'd1', stage: 'closed_won', client_profile_id: null };
  assert.deepEqual(planDealInvite({ email: 'Ana@Gmail.com', dealId: 'd1' }, null, won), { ok: true, email: 'ana@gmail.com', linkType: 'invite' });
  assert.equal(planDealInvite({ email: 'ana@gmail.com', dealId: 'd1' }, { id: 'u1', role: 'cliente' }, won).linkType, 'magiclink');
  assert.equal(planDealInvite({ email: 'a@b.co', dealId: 'd1' }, null, { ...won, stage: 'negotiation' }).status, 409);
  assert.equal(planDealInvite({ email: 'a@b.co', dealId: 'd1' }, null, { ...won, client_profile_id: 'other' }).status, 409);
  assert.equal(planDealInvite({ email: 'a@b.co', dealId: 'd1' }, { id: 'other', role: 'cliente' }, { ...won, client_profile_id: 'other' }).ok, true);
  assert.equal(planDealInvite({ email: 'a@b.co', dealId: 'd1' }, null, null).status, 404);
  assert.equal(planDealInvite({ email: 'a@b.co', dealId: '' }, null, won).error, 'dealId is required');
  assert.equal(planDealInvite({ email: 'a@nebustudio.com', dealId: 'd1' }, { id: 'u1', role: 'dev' }, won).status, 409);
});

test('socio: solo con cliente principal ya ligado, nunca el mismo cliente ni alguien del equipo', async () => {
  const { planPartnerInvite } = await import('./clientInvite.js');
  const deal = { id: 'd1', stage: 'closed_won', client_profile_id: 'main' };
  assert.deepEqual(planPartnerInvite({ email: ' Socio@Gmail.com ', dealId: 'd1' }, null, deal), { ok: true, email: 'socio@gmail.com', linkType: 'invite' });
  assert.equal(planPartnerInvite({ email: 's@gmail.com', dealId: 'd1' }, { id: 'u2', role: 'cliente' }, deal).linkType, 'magiclink');
  assert.equal(planPartnerInvite({ email: 's@gmail.com', dealId: 'd1' }, null, { ...deal, client_profile_id: null }).error, 'Invite the main client first');
  assert.equal(planPartnerInvite({ email: 's@gmail.com', dealId: 'd1' }, { id: 'main', role: 'cliente' }, deal).error, 'That email is already the main client');
  assert.equal(planPartnerInvite({ email: 'd@nebustudio.com', dealId: 'd1' }, { id: 'u3', role: 'dev' }, deal).status, 409);
  assert.equal(planPartnerInvite({ email: 's@gmail.com', dealId: 'd1' }, null, { ...deal, stage: 'proposal' }).status, 409);
  assert.equal(planPartnerInvite({ email: 's@gmail.com', dealId: 'd1' }, null, null).status, 404);
});
