import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { checkProject, errorsOf, newErrors, errorRules } from '../src/utils/wyrdChecks.js';

// Archivos reales de Priority (ronda 3, priority_3.zip) con los 13 errores conocidos.
const ROOT = join(process.cwd(), 'server', 'fixtures', 'priority', 'p3');
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const load = () => new Map(walk(ROOT).map((f) => [relative(ROOT, f).split(sep).join('/'), readFileSync(f, 'utf8')]));

test('priority_3: 13 errores y 5 avisos, cada regla con su cuenta', () => {
  const found = checkProject(load());
  assert.equal(errorsOf(found).length, 13);
  assert.equal(found.length - 13, 5);
  const by = {};
  for (const x of errorsOf(found)) by[x.rule] = (by[x.rule] ?? 0) + 1;
  assert.deepEqual(by, {
    'alpha-entero': 5, 'foto-stock': 1, 'texto-interno': 2, 'llaves-imagen': 1,
    'interes-invalido': 1, 'campo-inexistente': 1, 'imagen-sin-usar': 1, duplicado: 1,
  });
});

test('acepta un objeto y rutas con barra invertida (CLI en Windows)', () => {
  const asObject = Object.fromEntries([...load()].map(([p, c]) => [p.replace(/\//g, '\\'), c]));
  assert.equal(errorsOf(checkProject(asObject)).length, 13);
});

test('corregir los defectos deja 0 errores y newErrors detecta los nuevos', () => {
  const files = load();
  const before = checkProject(files);
  const fixed = new Map(files);
  for (const [p, c] of files) fixed.set(p, c.replace(/(hsl\(var\(--[\w-]+\))\/(\d+)\)/g, (_, a, n) => `${a}/${Number(n) / 100})`));
  const after = checkProject(fixed);
  assert.equal(errorsOf(after).filter((x) => x.rule === 'alpha-entero').length, 0);
  assert.equal(newErrors(before, after).length, 0);
  // una vuelta que mete un texto interno nuevo
  const worse = new Map(fixed).set('src/pages/Index.tsx', fixed.get('src/pages/Index.tsx') + '\nexport const X = () => <p>Próximamente</p>;\n');
  assert.deepEqual(newErrors(after, checkProject(worse)).map((x) => x.rule), ['texto-interno']);
  assert.ok(errorRules(before).includes('campo-inexistente'));
});

// Bloque 2: las reglas B del prompt del generador y el revisor dicen lo mismo.
test('el prompt del generador trae las reglas B1–B9 y sus ejemplos buenos pasan el revisor', () => {
  const rules = readFileSync(join(process.cwd(), 'src', 'services', 'promptRules.ts'), 'utf8');
  const block = rules.slice(rules.indexOf('SITE QUALITY RULES'), rules.indexOf('SECTION GRANULARITY'));
  assert.ok(block.length > 500, 'bloque presente antes de SECTION GRANULARITY');
  for (const needle of ['/ 0.05', 'area.image', 'StickyCta', 'próximamente', 'Pexels', 'font-mono', '18px', '4.5:1', '--brand-on-primary']) {
    assert.ok(block.includes(needle), `falta: ${needle}`);
  }
  const good = "export const A = () => <div className=\"bg-[hsl(var(--brand-primary)_/_0.05)] border-[hsl(var(--brand-primary)/5%)]\" />;";
  assert.equal(errorsOf(checkProject({ 'src/components/sections/A.tsx': good })).length, 0);
});
