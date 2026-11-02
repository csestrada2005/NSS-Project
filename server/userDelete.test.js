import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planUserDelete, isForeignKeyError } from './userDelete.js';

test('no existe → 404; uno mismo → 400; otro admin → 409', () => {
  assert.deepEqual(planUserDelete({ actorId: 'a', target: null }), { ok: false, status: 404, code: 'not_found', error: 'User not found' });
  assert.equal(planUserDelete({ actorId: 'a', target: { id: 'a', role: 'admin' } }).code, 'self');
  const r = planUserDelete({ actorId: 'a', target: { id: 'b', role: 'admin' } });
  assert.deepEqual([r.ok, r.status, r.code], [false, 409, 'is_admin']);
});

test('se puede eliminar a quien no es admin: sin rol, equipo o cliente', () => {
  for (const role of [null, 'dev', 'vendedor', 'cliente', 'marketing']) assert.equal(planUserDelete({ actorId: 'a', target: { id: 'b', role } }).ok, true, String(role));
});

test('reconoce el error de llave foránea (historial) y no confunde otros', () => {
  assert.equal(isForeignKeyError({ code: '23503', message: 'update or delete on table "users" violates foreign key constraint' }), true);
  assert.equal(isForeignKeyError({ message: 'Database error deleting user' }), true);
  assert.equal(isForeignKeyError({ message: 'network down' }), false);
  assert.equal(isForeignKeyError(null), false);
});
