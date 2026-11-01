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

// Bloque 2 (corrección): UNA bandera de stock para el generador (pool) y el revisor (foto-stock), leída de la ficha.
import { sheetAllowsStock } from '../src/utils/clientSheet.js';
const FICHA = (rules) => `## Ficha del cliente\n\n### Reglas obligatorias\n${rules}\n\n### Textos exactos\n- x\n`;
const POOL = '\n## Approved Image Pool\n\n| URL | alt |\n| https://images.unsplash.com/photo-1?fit=max | a |\n\n## Otro\n';
const HERO = (url) => `export const H = () => <img src="${url}" alt="x" />;`;

test('sheetAllowsStock: la ficha de priority_3 prohíbe stock; sin ficha o sin mención se permite', () => {
  assert.equal(sheetAllowsStock(readFileSync(join(ROOT, 'DESIGN.md'), 'utf8')), false);
  assert.equal(sheetAllowsStock(FICHA('- No usar fotografía de stock')), false);
  assert.equal(sheetAllowsStock(FICHA('- Una sola página, sin menú')), true);
  assert.equal(sheetAllowsStock('# DESIGN.md sin ficha'), true);
});

test('priority_3: la foto de Unsplash del hero sigue siendo error, por la ficha (aunque el pool exista)', () => {
  const stock = errorsOf(checkProject(load())).filter((x) => x.rule === 'foto-stock');
  assert.equal(stock.length, 1);
  assert.match(stock[0].msg, /ficha las prohíbe/);
});

test('ficha que permite stock: solo vale el pool; cualquier otra URL de stock es error', () => {
  const md = FICHA('- Tono cálido') + POOL;
  const inPool = checkProject({ 'DESIGN.md': md, 'src/components/sections/H.tsx': HERO('https://images.unsplash.com/photo-1?fit=max&w=800') });
  assert.equal(errorsOf(inPool).filter((x) => x.rule === 'foto-stock').length, 0);
  const outside = checkProject({ 'DESIGN.md': md, 'src/components/sections/H.tsx': HERO('https://images.unsplash.com/photo-999') });
  assert.match(errorsOf(outside)[0].msg, /pool aprobado/);
  // sin pool y sin ficha: ningún stock vale
  assert.equal(errorsOf(checkProject({ 'src/components/sections/H.tsx': HERO('https://images.unsplash.com/photo-1') })).length, 1);
  // la ficha prohíbe: ni siquiera la URL del pool
  const banned = checkProject({ 'DESIGN.md': FICHA('- Sin fotos de stock') + POOL, 'src/components/sections/H.tsx': HERO('https://images.unsplash.com/photo-1?fit=max') });
  assert.equal(errorsOf(banned).length, 1);
});

// A4: un archivo subido que ningún archivo del sitio usa y que la ficha no declara «No usado» es un AVISO con el nombre.
import { unusedAssets } from '../src/utils/wyrdChecks.js';
test('asset-sin-usar: AVISO por cada imagen subida que nadie usa; «No usado: … porque …» lo justifica; no bloquea', () => {
  const U = (n) => `https://x.supabase.co/storage/v1/object/public/project-assets/p/ab12cd34-${n}`;
  const md = (extra = '') => `## Client photos\n\n| URL | Role |\n| --- | --- |\n| ${U('salud.webp')} | illustration |\n| ${U('vida.webp')} | illustration |\n| ${U('logo.webp')} | logo |\n${extra}\n## Otro\n`;
  const site = { 'src/data/site.json': `{"logo":"${U('logo.webp')}"}`, 'src/components/sections/A.tsx': `export const A = () => <img src="${U('salud.webp')}" alt="" />;` };
  const found = checkProject({ 'DESIGN.md': md(), ...site });
  assert.deepEqual(unusedAssets(found), ['vida.webp']);
  assert.equal(found.find((x) => x.rule === 'asset-sin-usar').level, 'AVISO');
  assert.match(found.find((x) => x.rule === 'asset-sin-usar').msg, /^No usamos tu imagen vida\.webp/);
  assert.equal(errorsOf(found).length, 0);
  // la ficha lo declara
  const declared = md('\n### Reglas obligatorias\n- No usado: vida.webp porque la línea de vida ya cuenta esa historia (propuesta)\n');
  assert.deepEqual(unusedAssets(checkProject({ 'DESIGN.md': declared, ...site })), []);
});
