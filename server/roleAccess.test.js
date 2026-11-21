import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAccess, canUseForge } from '../src/utils/roleAccess.js';

test('Deals: admin y vendedor entran; dev y cliente no, ni por URL directa', () => {
  for (const r of ['admin', 'vendedor', null]) assert.equal(canAccess(r, '/deals'), true, String(r));
  for (const r of ['dev', 'cliente']) assert.equal(canAccess(r, '/deals'), false, r);
});

test('Cliente: sólo Resumen, Mi proyecto, Pagos y Notificaciones (ya no acepta propuestas en la app)', () => {
  for (const p of ['/', '/portal', '/finance', '/notifications']) assert.equal(canAccess('cliente', p), true, p);
  for (const p of ['/projects', '/my-projects', '/deals', '/forge', '/finanzas', '/proposals']) assert.equal(canAccess('cliente', p), false, p);
});

test('Proyectos: sólo admin; Forge: sólo admin y dev', () => {
  for (const r of ['vendedor', 'dev', 'cliente', 'finanzas']) assert.equal(canAccess(r, '/projects'), false, r);
  assert.equal(canAccess('admin', '/projects'), true);
  for (const x of ['admin', 'dev', null]) assert.equal(canUseForge(x), true, String(x));
  for (const x of ['vendedor', 'cliente', 'marketing', 'finanzas', 'socio']) assert.equal(canUseForge(x), false, x);
});

test('vendedor: sin Forge ni aprobaciones, ni por URL directa; con deals, leads y proyectos', () => {
  assert.equal(canAccess('vendedor', '/roles'), false);
  assert.equal(canAccess('vendedor', '/forge'), false);
  assert.equal(canAccess('vendedor', '/deals'), true);
  assert.equal(canAccess('vendedor', '/leads'), true);
  assert.equal(canAccess('vendedor', '/contacts'), false);
  assert.equal(canAccess('vendedor', '/project/abc/status'), true);
  assert.equal(canAccess('vendedor', '/rolesx'), false);
});

test('roles nuevos: sólo inicio, notificaciones, ajustes y pendientes', () => {
  for (const r of ['marketing', 'disenadora', 'finanzas', 'socio']) {
    assert.equal(canAccess(r, '/'), true);
    assert.equal(canAccess(r, '/settings'), true);
    assert.equal(canAccess(r, '/finance'), false, r);
    assert.equal(canAccess(r, '/deals'), false, r);
  }
});

test('leads: vendedor, marketing y admin entran; dev y cliente no, ni por URL directa', () => {
  for (const r of ['vendedor', 'marketing', 'admin']) assert.equal(canAccess(r, '/leads'), true, r);
  for (const r of ['dev', 'cliente']) assert.equal(canAccess(r, '/leads'), false, r);
  assert.equal(canAccess('dev', '/deals'), false);
  assert.equal(canAccess('finanzas', '/leads'), false);
});

test('Equipo y Roles: sólo el admin entra, ni por URL directa', () => {
  for (const path of ['/team', '/roles']) {
    assert.equal(canAccess('admin', path), true, path);
    for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, path), false, `${r} ${path}`);
  }
});

test('Pendientes: todo el equipo entra (vendedor, marketing, diseñadora, finanzas, socio, dev, admin); el cliente no', () => {
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'admin']) assert.equal(canAccess(r, '/tasks'), true, r);
  assert.equal(canAccess('cliente', '/tasks'), false);
});

test('Grupos: todo el equipo entra (incluye dev y admin); el cliente no', () => {
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'admin']) assert.equal(canAccess(r, '/groups'), true, r);
  assert.equal(canAccess('cliente', '/groups'), false);
});

test('Contenido: sólo marketing, diseñadora y admin entran, ni por URL directa', () => {
  for (const r of ['marketing', 'disenadora', 'admin']) assert.equal(canAccess(r, '/content'), true, r);
  for (const r of ['vendedor', 'finanzas', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, '/content'), false, r);
});

test('Finanzas: sólo admin y finanzas entran, ni por URL directa', () => {
  for (const r of ['admin', 'finanzas']) assert.equal(canAccess(r, '/finanzas'), true, r);
  for (const r of ['vendedor', 'marketing', 'disenadora', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, '/finanzas'), false, r);
  assert.equal(canAccess('vendedor', '/finance'), true);   // sólo sus propios pagos (la pantalla no muestra dinero de la empresa)
});

test('Créditos: sólo el admin entra, ni por URL directa', () => {
  assert.equal(canAccess('admin', '/credits'), true);
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, '/credits'), false, r);
});

test('Oficina: todo el equipo entra (incluye dev y admin); el cliente no, ni por URL directa', () => {
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'admin']) assert.equal(canAccess(r, '/office'), true, r);
  assert.equal(canAccess('cliente', '/office'), false);
});

test('Analista: sólo el admin entra, ni por URL directa', () => {
  assert.equal(canAccess('admin', '/analyst'), true);
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, '/analyst'), false, r);
});

test('Clientes: sólo el admin entra, ni por URL directa', () => {
  assert.equal(canAccess('admin', '/clients'), true);
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, '/clients'), false, r);
});

test('Plan de clientes: entran el admin y el vendedor; los demás no, ni por URL directa (el dev y el cliente lo ven DENTRO de su proyecto)', () => {
  for (const r of ['admin', 'vendedor']) assert.equal(canAccess(r, '/plans'), true, r);
  for (const r of ['marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, '/plans'), false, r);
});

test('Carpetas: sólo el admin, ni por URL directa; Reglas de Wyrd: sólo admin y dev', () => {
  assert.equal(canAccess('admin', '/folders'), true);
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'dev', 'cliente']) assert.equal(canAccess(r, '/folders'), false, r);
  for (const r of ['admin', 'dev']) assert.equal(canAccess(r, '/rules'), true, r);
  for (const r of ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio', 'cliente']) assert.equal(canAccess(r, '/rules'), false, r);
});
