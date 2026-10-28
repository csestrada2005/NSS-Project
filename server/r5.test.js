import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DIRECTIONS } from '../src/services/design/directions.js';

// 2026-10-28 — R4 y R5: la revisión visual pendiente se avisa; el movimiento deja de empujar la portada prohibida.
const all = Object.values(DIRECTIONS).flatMap((d) => Object.values(d.versions ?? {}).map((v) => v.spec ?? v));

test('ninguna dirección exige la receta de portada animada (enseñaba la portada centrada sobre slate-950)', () => {
  const recipes = all.flatMap((s) => s?.recipes ?? []);
  assert.ok(recipes.length > 0, 'las direcciones siguen trayendo sus otras recetas');
  assert.ok(!recipes.includes('framer-motion-hero-entrance'));
});

test('el ejemplo de la receta de portada ya no es una portada centrada sobre slate-950 con texto blanco', () => {
  const src = fs.readFileSync(new URL('../src/services/patterns/registry.ts', import.meta.url), 'utf8');
  const at = src.indexOf('"id": "framer-motion-hero-entrance"');
  const entry = src.slice(at, src.indexOf('"maxTokenEstimate"', at));
  assert.ok(!/slate-950|text-center|text-white/.test(entry.split('"rules"')[0]));
});

test('R4: los dos avisos de revisión pendiente existen en español e inglés', () => {
  for (const lang of ['es', 'en']) {
    const t = fs.readFileSync(new URL(`../src/i18n/forge/${lang}.ts`, import.meta.url), 'utf8');
    assert.match(t, /'visual\.reviewPending'/);
    assert.match(t, /'visual\.repairPending'/);
  }
});
