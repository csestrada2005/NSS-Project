import { test } from 'node:test';
import assert from 'node:assert/strict';
import { salvageSteps, planTruncatedTelemetry } from '../src/utils/planSalvage.js';

// planSalvage — fusible del plan sin tope (2026-10-12): si la respuesta del
// Architect se corta por largo, se rescatan los pasos completos.

const step = (n) => ({ order: n, description: `Step {${n}} with "quotes" and ] bracket`, file_path: `src/f${n}.tsx`, action: 'create', requires_steps: [] });

test('objeto {steps} cortado a mitad del tercer paso → rescata los dos completos', () => {
  const full = JSON.stringify({ deletion_targets: [], steps: [step(1), step(2), step(3)] });
  const cut = full.slice(0, full.indexOf('"src/f3.tsx"'));
  assert.deepEqual(salvageSteps(cut).map((s) => s.order), [1, 2]);
});

test('array pelado (contrato anterior) y con fences de markdown', () => {
  const full = '```json\n' + JSON.stringify([step(1), step(2)]);
  assert.deepEqual(salvageSteps(full.slice(0, -10)).map((s) => s.order), [1]);
});

test('llaves y corchetes dentro de strings no confunden el corte', () => {
  const full = JSON.stringify([step(1)]);
  const [s1] = salvageSteps(full);
  assert.equal(s1.description, 'Step {1} with "quotes" and ] bracket');
});

test('texto sin array, vacío o basura → nada', () => {
  assert.deepEqual(salvageSteps(''), []);
  assert.deepEqual(salvageSteps('no json here'), []);
  assert.deepEqual(salvageSteps('[{"order": 1, "desc'), []);
});

test('telemetría sólo cuando se cortó', () => {
  assert.equal(planTruncatedTelemetry(false, 5), '');
  assert.equal(planTruncatedTelemetry(true, 23), ' [PLAN_TRUNCATED:23]');
});
