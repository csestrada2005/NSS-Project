import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRoleGrant, planRoleRevoke, GRANTABLE_ROLES } from './roleGrant.js';

const target = (o = {}) => ({ id: 'u2', email: 'ana@nebustudio.com', role: null, ...o });
const plan = (o = {}) => planRoleGrant({ actorId: 'u1', target: target(), role: 'vendedor', ...o });

test('otorga un rol de equipo a alguien con correo Nebu: aprobado y sin petición pendiente', () => {
  const r = plan();
  assert.equal(r.ok, true);
  assert.deepEqual(r.update, { role: 'vendedor', role_approved: true, pending_role: null });
  assert.equal(r.notification.type, 'role_changed');
});

test('admin y socio SÍ se pueden otorgar aquí (no en el onboarding)', () => {
  for (const role of ['admin', 'socio']) assert.equal(plan({ role }).ok, true, role);
  assert.deepEqual([...GRANTABLE_ROLES].sort(), ['admin', 'dev', 'disenadora', 'finanzas', 'marketing', 'socio', 'vendedor']);
});

test('roles que no existen o que no se otorgan (cliente, jefe, vacío) se rechazan con 400', () => {
  for (const role of ['cliente', 'jefe', '', null, undefined]) {
    const r = plan({ role });
    assert.equal(r.ok, false, String(role));
    assert.equal(r.status, 400);
  }
});

test('con el dominio exigido, un correo fuera de @nebustudio.com no recibe rol de equipo, ni siquiera socio', () => {
  for (const email of ['x@gmail.com', null, 'a@nebustudio.com.evil.io']) {
    const r = plan({ target: target({ email }), role: 'socio', enforceDomain: true });
    assert.equal(r.ok, false, String(email));
    assert.equal(r.status, 400);
  }
});

test('nadie cambia su propio rol', () => {
  const r = plan({ target: target({ id: 'u1', role: 'admin' }), role: 'vendedor' });
  assert.deepEqual([r.ok, r.status], [false, 400]);
});

test('un cliente no se convierte en equipo; mismo rol = 409; usuario inexistente = 404', () => {
  assert.equal(plan({ target: target({ role: 'cliente' }) }).status, 409);
  assert.equal(plan({ target: target({ role: 'vendedor' }) }).status, 409);
  assert.equal(plan({ target: null }).status, 404);
});

test('cambiar de un rol de equipo a otro funciona (vendedor → marketing)', () => {
  const r = plan({ target: target({ role: 'vendedor' }), role: 'marketing' });
  assert.equal(r.ok, true);
  assert.equal(r.update.role, 'marketing');
});

test('quitar acceso: deja al usuario sin rol ni petición; no a uno mismo, ni a clientes, ni a quien ya no tiene rol', () => {
  const r = planRoleRevoke({ actorId: 'u1', target: { id: 'u2', role: 'vendedor' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.update, { role: null, role_approved: false, pending_role: null });
  assert.equal(r.notification.type, 'role_revoked');
  assert.equal(planRoleRevoke({ actorId: 'u1', target: { id: 'u1', role: 'admin' } }).status, 400);
  assert.equal(planRoleRevoke({ actorId: 'u1', target: { id: 'u2', role: 'cliente' } }).status, 409);
  assert.equal(planRoleRevoke({ actorId: 'u1', target: { id: 'u2', role: null } }).status, 409);
  assert.equal(planRoleRevoke({ actorId: 'u1', target: null }).status, 404);
});

test('por ahora (dominio sin exigir, pedido de Samuel): un correo de cualquier dominio recibe rol; sin correo, no', () => {
  assert.equal(plan({ target: target({ email: 'x@gmail.com' }) }).ok, true);
  assert.equal(plan({ target: target({ email: null }) }).status, 400);
});
