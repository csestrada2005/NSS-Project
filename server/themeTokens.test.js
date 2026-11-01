import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Bloque 1d: el tema claro del CRM debe redefinir TODOS los colores del tema oscuro (si no, una pantalla queda mitad
// clara y mitad oscura), y las fuentes alojadas en el sitio deben existir (Google Fonts no carga desde China).
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const block = (selector) => {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `no existe ${selector}`);
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
};
const keys = (b, re) => [...b.matchAll(re)].map((m) => m[1]);

test('el tema claro redefine todos los --color-* del oscuro (salvo el rojo, que es el mismo en ambos)', () => {
  const dark = keys(block('.nebu-modal,\n.wyrd-root,\n.nebu-crm {'), /(--color-[a-z-]+):/g).filter((k) => k !== '--color-primary' && k !== '--color-ring');
  const light = new Set(keys(block(':root[data-theme="light"] :is(.nebu-crm, .wyrd-root, .nebu-modal) {'), /(--color-[a-z-]+):/g));
  assert.ok(dark.length >= 10);
  for (const k of dark) assert.ok(light.has(k), `falta ${k} en el tema claro`);
});

test('el tema claro cubre la escala neutral completa y los tokens hsl() que leen las reglas globales', () => {
  const b = block(':root[data-theme="light"] :is(.nebu-crm, .wyrd-root, .nebu-modal) {');
  for (const n of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]) assert.match(b, new RegExp(`--color-neutral-${n}:`), `neutral-${n}`);
  for (const v of ['--background', '--foreground', '--card', '--muted', '--accent', '--border', '--primary', '--ring']) assert.match(b, new RegExp(`${v}:`), v);
});

test('el tema claro cubre CRM, Wyrd y modales, y trae su propia sidebar (si no, queda oscura en modo claro)', () => {
  const b = block(':root[data-theme="light"] :is(.nebu-crm, .wyrd-root, .nebu-modal) {');
  for (const v of ['--sidebar-background', '--sidebar-foreground', '--sidebar-accent', '--sidebar-border']) assert.match(b, new RegExp(`${v}:`), v);
});

test('dark y light usan el MISMO rojo de marca (#D62828 / hsl 0 69% 48%)', () => {
  assert.equal(/355 78% 56%/.test(css), false);
  assert.equal(/hsl(0 100% 48%)/.test(css), false);
  assert.equal((css.match(/--primary: 0 69% 48%;/g) || []).length >= 2, true);
});

test('las fuentes de la landing existen como archivos', () => {
  for (const f of ['archivo-black-400', 'hind-400', 'hind-600', 'hind-700']) {
    assert.ok(css.includes(`/fonts/${f}.woff2`), f);
    assert.ok(existsSync(new URL(`../public/fonts/${f}.woff2`, import.meta.url)), f);
  }
});
