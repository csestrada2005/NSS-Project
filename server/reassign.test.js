import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planReassign } from './reassign.js';

const lead = (o = {}) => ({ id: 'l1', name: 'Cafe Luna', type: 'lead', owner_id: 'v1', ...o });
const deal = (o = {}) => ({ id: 'd1', title: 'Sitio Luna', user_id: 'v1', ...o });
const to = (o = {}) => ({ id: 'v2', role: 'vendedor', ...o });
const NOW = '2026-11-02T10:00:00Z';

test('lead: pasa al otro vendedor, sale del Pool, y se avisa al nuevo dueño y al anterior', () => {
  const r = planReassign({ kind: 'lead', row: lead(), toProfile: to(), now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.table, 'contacts');
  assert.deepEqual(r.update, { owner_id: 'v2', in_pool: false, claimed_at: NOW });
  assert.deepEqual(r.notifications.map((n) => [n.user_id, n.type]), [['v2', 'lead_assigned'], ['v1', 'lead_reassigned']]);
  assert.match(r.notifications[0].body, /Cafe Luna/);
});

test('lead del Pool (sin dueño): se asigna y sólo se avisa al que lo recibe', () => {
  const r = planReassign({ kind: 'lead', row: lead({ owner_id: null }), toProfile: to(), now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.notifications.length, 1);
});

test('deal: cambia de vendedor (user_id) y avisa a los dos', () => {
  const r = planReassign({ kind: 'deal', row: deal(), toProfile: to() });
  assert.equal(r.ok, true);
  assert.equal(r.table, 'deals');
  assert.deepEqual(r.update, { user_id: 'v2' });
  assert.deepEqual(r.notifications.map((n) => n.type), ['deal_assigned', 'deal_reassigned']);
});

test('también se puede asignar a un admin (los admins venden); a marketing, dev o cliente no', () => {
  assert.equal(planReassign({ kind: 'lead', row: lead(), toProfile: to({ role: 'admin' }) }).ok, true);
  for (const role of ['marketing', 'dev', 'cliente', 'finanzas', 'socio', null]) {
    const r = planReassign({ kind: 'lead', row: lead(), toProfile: to({ role }) });
    assert.deepEqual([r.ok, r.status], [false, 400], String(role));
  }
});

test('errores: tipo inválido 400, no existe 404, mismo dueño 409, contacto que no es lead 400, destinatario inexistente 404', () => {
  assert.equal(planReassign({ kind: 'project', row: lead(), toProfile: to() }).status, 400);
  assert.equal(planReassign({ kind: 'lead', row: null, toProfile: to() }).status, 404);
  assert.equal(planReassign({ kind: 'deal', row: deal({ user_id: 'v2' }), toProfile: to() }).status, 409);
  assert.equal(planReassign({ kind: 'lead', row: lead({ owner_id: 'v2' }), toProfile: to() }).status, 409);
  assert.equal(planReassign({ kind: 'lead', row: lead({ type: 'client' }), toProfile: to() }).status, 400);
  assert.equal(planReassign({ kind: 'lead', row: lead(), toProfile: null }).status, 404);
});
