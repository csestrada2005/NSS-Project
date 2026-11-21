import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMessages, isTeamRole, AI_LIMITS } from './aiGuard.js';

test('roles: el equipo entra; cliente y sin rol, no', () => {
  for (const r of ['admin', 'dev', 'vendedor', 'marketing', 'disenadora', 'finanzas', 'socio']) assert.equal(isTeamRole(r), true);
  assert.equal(isTeamRole('cliente'), false);
  assert.equal(isTeamRole(null), false);
});
test('mensajes: límites de cantidad, tamaño y rol', () => {
  const m = (n) => Array.from({ length: n }, () => ({ role: 'user', content: 'hola' }));
  assert.equal(checkMessages(m(30)).ok, true);
  assert.equal(checkMessages(m(31)).ok, false);
  assert.equal(checkMessages([]).ok, false);
  assert.equal(checkMessages('x').ok, false);
  assert.equal(checkMessages([{ role: 'system', content: 'x' }]).ok, false);
  assert.equal(checkMessages([{ role: 'user', content: 'a'.repeat(AI_LIMITS.chars) }]).ok, false);
});
