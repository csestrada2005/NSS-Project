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

// R1 (hallazgo 16): Inter se prohíbe como elección de Wyrd, no cuando la marca la nombra.
import { lintFiles } from '../src/utils/directionLint.js';
const CSS = ':root { font-family: Inter, sans-serif; }';
const withMd = (typography) => new Map([
  ['DESIGN.md', `# Design Brief\n\n- **Art direction:** minimal-swiss@1\n\n## Typography\n\n${typography}\n`],
  ['src/index.css', CSS],
]);

test('Inter en el CSS es una violación si Wyrd la eligió, y no lo es si la ficha de la marca la nombra', () => {
  const wyrd = lintFiles(withMd('- **Headings:** Montserrat\n- **Body:** Nunito Sans'));
  assert.ok(wyrd.violations.some((v) => v.rule === 'fonts'), 'la elección de Wyrd sigue prohibida');
  const brand = lintFiles(withMd('- **Headings:** Inter\n- **Body:** Inter'));
  assert.ok(!brand.violations.some((v) => v.rule === 'fonts'), 'la letra de la marca se respeta');
  const override = lintFiles(new Map([...withMd('- **Headings:** Montserrat'), ['DESIGN.md', '- **Art direction:** minimal-swiss@1\n\n## User overrides\n\n- fonts: Inter 700 / Inter 400\n']]));
  assert.ok(!override.violations.some((v) => v.rule === 'fonts'));
});

// R8a (tipo 7): el precio ya no elige la dirección; la IA decide y sólo la energía o el fondo la descartan.
import { buildDirectionOptions } from '../src/utils/directionProposal.js';
test('una marca accesible puede recibir la dirección sobria que la IA propone (el precio ya no la descarta)', () => {
  const palette = [{ var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' }];
  const opts = buildDirectionOptions({ palette, aiDirections: [{ id: 'minimal-swiss', why: 'sobria y clara' }], hints: { positioning: { price: 'accessible' } } });
  assert.equal(opts.find((o) => o.recommended)?.id, 'minimal-swiss');
});
