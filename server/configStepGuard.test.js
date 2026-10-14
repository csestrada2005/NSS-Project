import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropConfigSteps } from '../src/utils/configStepGuard.js';

// 2026-10-13: la IA tocó package.json pese a la regla del Architect.
const step = (order, file_path, requires_steps = []) => ({ order, file_path, description: 'x', action: 'modify', requires_steps });

test('package.json siempre fuera: la auditoría de dependencias lo mantiene', () => {
  const r = dropConfigSteps([step(1, 'package.json'), step(2, 'src/components/Hero.tsx', [1])], 'añade framer-motion al package.json');
  assert.deepEqual(r.dropped, ['package.json']);
  assert.deepEqual(r.steps.map((s) => s.file_path), ['src/components/Hero.tsx']);
  assert.deepEqual(r.steps[0].requires_steps, []);
});

test('vite.config y tsconfig fuera salvo que el usuario los nombre', () => {
  const plan = [step(1, 'vite.config.ts'), step(2, 'tsconfig.app.json'), step(3, 'src/App.tsx', [1, 2])];
  const r = dropConfigSteps(plan, 'Una web para mi clínica dental');
  assert.deepEqual(r.dropped, ['vite.config.ts', 'tsconfig.app.json']);
  assert.deepEqual(r.steps[0].requires_steps, []);
  const asked = dropConfigSteps(plan, 'Cambia el puerto en vite.config.ts');
  assert.deepEqual(asked.dropped, []);
  assert.equal(asked.steps.length, 3);
});

test('un plan normal no cambia', () => {
  const plan = [step(1, 'src/data/services.ts'), step(2, 'src/components/sections/ServicesSection.tsx', [1])];
  const r = dropConfigSteps(plan, 'Sección de servicios');
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(r.steps, plan);
});

test('el manifiesto de kits nunca lo escribe la IA (2026-10-14)', () => {
  const r = dropConfigSteps([step(1, 'src/kits/manifest.json'), step(2, 'src/App.tsx', [1])], 'cambia el manifest de kits');
  assert.deepEqual(r.dropped, ['src/kits/manifest.json']);
  assert.deepEqual(r.steps[0].requires_steps, []);
});
