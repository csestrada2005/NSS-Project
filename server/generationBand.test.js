import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generationBand } from '../src/utils/generationBand.js';

// 2026-10-12 (Z1a): al preparar la primera generación la barra marcaba 99 %.

test('preparando (generación inicial pendiente, aún sin arrancar): tramo inicial, no 99 %', () => {
  assert.deepEqual(generationBand({ progress: null, isGenerating: false, awaitingInitialGeneration: true }), [0, 0.05]);
});

test('generando sin pasos todavía (planeando): tramo inicial', () => {
  assert.deepEqual(generationBand({ progress: null, isGenerating: true, awaitingInitialGeneration: false }), [0, 0.05]);
});

test('cada paso ocupa su parte de 5–95 %', () => {
  const [a, b] = generationBand({ progress: { step: 1, total: 10 }, isGenerating: true, awaitingInitialGeneration: false });
  assert.ok(Math.abs(a - 0.05) < 1e-9 && Math.abs(b - 0.14) < 1e-9);
  const [, end] = generationBand({ progress: { step: 10, total: 10 }, isGenerating: true, awaitingInitialGeneration: false });
  assert.ok(Math.abs(end - 0.95) < 1e-9);
});

test('pasos terminados, esperando el primer compile: 95–99 %', () => {
  assert.deepEqual(generationBand({ progress: null, isGenerating: false, awaitingInitialGeneration: false }), [0.95, 0.99]);
});
