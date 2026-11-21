import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakeDb.js';
import { cleanReason, reassignEntry, roleEntry, writeAudit } from './audit.js';

test('reasignar: guarda de quién a quién, el motivo recortado y a qué lead/deal pertenece', () => {
  const lead = reassignEntry({ actorId: 'a1', kind: 'lead', id: 'l1', from: { id: 'v1', name: 'Vera' }, to: { id: 'v2', name: 'Vic' }, reason: '  Se fue de vacaciones  ' });
  assert.deepEqual([lead.action, lead.subject_type, lead.lead_id, lead.deal_id, lead.reason], ['lead_reassigned', 'lead', 'l1', null, 'Se fue de vacaciones']);
  assert.deepEqual([lead.old_value, lead.new_value], [{ owner_id: 'v1', owner_name: 'Vera' }, { owner_id: 'v2', owner_name: 'Vic' }]);
  const deal = reassignEntry({ actorId: 'a1', kind: 'deal', id: 'd1', from: null, to: { id: 'v2' } });         // venía del Pool, sin motivo
  assert.deepEqual([deal.lead_id, deal.deal_id, deal.old_value, deal.reason, deal.new_value.owner_name], [null, 'd1', null, null, null]);
});

test('motivo: vacío o no texto es nulo; se corta a 300', () => {
  assert.deepEqual([cleanReason('   '), cleanReason(5), cleanReason(undefined)], [null, null, null]);
  assert.equal(cleanReason('x'.repeat(400)).length, 300);
});

test('rol: guarda el rol anterior y el nuevo (nulo = sin rol)', () => {
  const e = roleEntry({ actorId: 'a1', userId: 'u1', action: 'role_granted', before: 'dev', after: 'vendedor' });
  assert.deepEqual([e.subject_type, e.subject_id, e.old_value, e.new_value], ['person', 'u1', { role: 'dev' }, { role: 'vendedor' }]);
  const r = roleEntry({ actorId: 'a1', userId: 'u1', action: 'role_rejected', before: null, after: null, extra: { old: { pending_role: 'dev' } } });
  assert.deepEqual(r.old_value, { role: null, pending_role: 'dev' });
});

test('writeAudit escribe el renglón; si la base falla, lo dice sin lanzar', async () => {
  const db = fakeDb({});
  assert.equal(await writeAudit(db, roleEntry({ actorId: 'a', userId: 'u', action: 'role_revoked', before: 'dev', after: null })), true);
  assert.equal(db._store.crm_audit_log.length, 1);
  const prev = console.error; console.error = () => {};
  try { assert.equal(await writeAudit(fakeDb({}, { failTables: ['crm_audit_log'] }), { action: 'x' }), false); } finally { console.error = prev; }
});
