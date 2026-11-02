import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanProjectId, isProjectBilled, projectPreflight, projectChargeResult } from './projectCredits.js';

const dev = { isDev: true, isAdmin: false, unlimited: false, balance: 5000 };
const FLOOR = 10;
const OPTS = { enforce: true, floor: FLOOR };
const PID = '3f2b8c1e-9a4d-4e6f-8b1c-2d3e4f5a6b7c';

test('cleanProjectId acepta un uuid y rechaza todo lo demás (viene del navegador)', () => {
  assert.equal(cleanProjectId(` ${PID.toUpperCase()} `), PID);
  for (const bad of [null, undefined, '', 'abc', 123, {}, `${PID}x`, "'; drop table x;--", PID.slice(1)]) assert.equal(cleanProjectId(bad), null, String(bad));
});

test('sólo un dev que no es admin ni ilimitado se cobra del proyecto; con el interruptor apagado, nadie', () => {
  assert.equal(isProjectBilled(dev, true), true);
  assert.equal(isProjectBilled(dev, false), false);
  assert.equal(isProjectBilled({ ...dev, isAdmin: true }, true), false);
  assert.equal(isProjectBilled({ ...dev, unlimited: true }, true), false);
  assert.equal(isProjectBilled({ ...dev, isDev: false }, true), false);       // vendedor, usuario normal, cliente...
  assert.equal(isProjectBilled(null, true), false);
});

test('revisión previa: los que no aplican siguen su flujo de siempre (null)', () => {
  assert.equal(projectPreflight({ ...dev, isDev: false }, PID, null, OPTS), null);
  assert.equal(projectPreflight({ ...dev, isAdmin: true }, PID, null, OPTS), null);
  assert.equal(projectPreflight(dev, PID, null, { enforce: false, floor: FLOOR }), null);
});

test('revisión previa de un dev: sin proyecto o sin fila o sin saldo mínimo se bloquea con motivo; con saldo pasa', () => {
  assert.deepEqual(projectPreflight(dev, null, { balance: 9999 }, OPTS).reason, 'PROJECT_REQUIRED');
  assert.deepEqual(projectPreflight(dev, PID, null, OPTS).reason, 'NO_PROJECT_CREDITS');
  assert.deepEqual(projectPreflight(dev, PID, { balance: 0 }, OPTS).reason, 'NO_PROJECT_CREDITS');
  assert.deepEqual(projectPreflight(dev, PID, { balance: FLOOR - 1 }, OPTS).allowed, false);
  assert.deepEqual(projectPreflight(dev, PID, { balance: FLOOR }, OPTS), { allowed: true, balance: FLOOR });
  assert.match(projectPreflight(dev, PID, null, OPTS).message, /pídeselos al admin/);
});

test('la cartera personal del dev NO cuenta: con 5000 en su cartera y 0 en el proyecto se bloquea igual', () => {
  assert.equal(projectPreflight({ ...dev, balance: 5000 }, PID, { balance: 0 }, OPTS).allowed, false);
});

test('resultado del cobro: completo, parcial (drenó a cero), sin saldo y sin respuesta de la base', () => {
  assert.deepEqual(projectChargeResult({ success: true, new_balance: 700, partial: false, charged: 300 }), { balance: 700, deducted: 300 });
  assert.deepEqual(projectChargeResult({ success: true, new_balance: 0, partial: true, charged: 200 }), { balance: 0, deducted: 200, partial: true });
  assert.deepEqual(projectChargeResult({ success: false, new_balance: 0, partial: false, charged: 0 }), { balance: 0, deducted: 0, insufficient: true });
  assert.deepEqual(projectChargeResult(null, 55), { balance: 55, deducted: 0 });
});
