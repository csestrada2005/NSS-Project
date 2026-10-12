import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSiteDataNote, MAX_DATA_FILES_TOTAL_CHARS } from '../src/utils/siteDataFiles.js';

// 2026-10-12: con un documento de por medio, la respuesta ve src/data/ para
// comparar sola ("¿están bien los precios con el PDF?" no traía pricing.ts).

const PRICING = "export const pricingCategories = [{ name: 'Montaña', items: [{ name: 'Ascenso Pico de Orizaba', price: 8900 }] }];";

test('trae pricing.ts aunque la pregunta diga "precios" y no "pricing"', () => {
  const files = new Map([
    ['src/data/pricing.ts', PRICING],
    ['src/data/site.ts', 'export const siteInfo = {};'],
    ['src/pages/Index.tsx', 'export default function Index() {}'],
  ]);
  const { note, paths } = buildSiteDataNote(files);
  assert.deepEqual(paths, ['src/data/site.ts', 'src/data/pricing.ts']);
  assert.match(note, /SITE DATA FILES/);
  assert.match(note, /price: 8900/);
  assert.match(note, /never ask the user to compare/);
  assert.doesNotMatch(note, /Index\.tsx/);
});

test('sólo src/data/ directo: ni subcarpetas ni otros directorios', () => {
  const files = new Map([
    ['src/data/nested/x.ts', 'a'],
    ['src/lib/data.ts', 'b'],
    ['src/data/faq.json', '{"q":1}'],
  ]);
  assert.deepEqual(buildSiteDataNote(files).paths, ['src/data/faq.json']);
});

test('sin src/data/ no añade nada', () => {
  assert.deepEqual(buildSiteDataNote(new Map([['src/App.tsx', 'x']])), { note: '', paths: [] });
});

test('tope total: nunca pasa de MAX_DATA_FILES_TOTAL_CHARS y avisa del recorte', () => {
  const big = 'x'.repeat(9000);
  const files = new Map([['src/data/a.ts', big], ['src/data/b.ts', big], ['src/data/c.ts', big], ['src/data/d.ts', big]]);
  const { note, paths } = buildSiteDataNote(files);
  const body = note.split('\n').filter((l) => /^x+$/.test(l)).join('');
  assert.ok(body.length <= MAX_DATA_FILES_TOTAL_CHARS);
  assert.match(note, /TRUNCATED/);
  assert.deepEqual(paths, ['src/data/a.ts', 'src/data/b.ts', 'src/data/c.ts']);
});
