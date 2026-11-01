import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAccess } from '../src/utils/roleAccess.js';

test('admin, dev y cliente no se restringen aquí (la base los limita)', () => {
  for (const r of ['admin', 'dev', 'cliente', null]) assert.equal(canAccess(r, '/metrics'), true, String(r));
});

test('vendedor: sin métricas ni AI Studio, ni por URL directa; con deals, contactos y proyectos', () => {
  assert.equal(canAccess('vendedor', '/metrics'), false);
  assert.equal(canAccess('vendedor', '/ai-studio'), false);
  assert.equal(canAccess('vendedor', '/deals'), true);
  assert.equal(canAccess('vendedor', '/project/abc/status'), true);
  assert.equal(canAccess('vendedor', '/metricsx'), false);
});

test('roles nuevos: sólo inicio, notificaciones y ajustes', () => {
  for (const r of ['marketing', 'disenadora', 'finanzas', 'socio']) {
    assert.equal(canAccess(r, '/'), true);
    assert.equal(canAccess(r, '/settings'), true);
    assert.equal(canAccess(r, '/finance'), false, r);
    assert.equal(canAccess(r, '/deals'), false, r);
  }
});
