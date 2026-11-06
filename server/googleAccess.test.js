import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canConnectGoogle, canToggleGoogle } from './googleAccess.js';

test('quién puede conectar Google', () => {
  assert.equal(canConnectGoogle({ role: 'admin', enabledGroupCount: 0 }), true);
  assert.equal(canConnectGoogle({ role: 'cliente', enabledGroupCount: 1 }), true);
  assert.equal(canConnectGoogle({ role: 'cliente', enabledGroupCount: 0 }), false);
  for (const role of ['dev', 'vendedor', 'marketing', 'finanzas', 'socio', 'disenadora', null, undefined]) assert.equal(canConnectGoogle({ role, enabledGroupCount: 5 }), false);
});

test('quién mueve el interruptor', () => {
  assert.equal(canToggleGoogle({ role: 'admin', isMember: false }), true);
  assert.equal(canToggleGoogle({ role: 'dev', isMember: true }), true);
  assert.equal(canToggleGoogle({ role: 'dev', isMember: false }), false);
  assert.equal(canToggleGoogle({ role: 'cliente', isMember: true }), false);
  assert.equal(canToggleGoogle({ role: 'vendedor', isMember: true }), false);
});
