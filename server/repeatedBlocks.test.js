import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectRepeatedBlocks, blocksTs, blocksMarkdown, parseBlocks, blockViolations, imageForItem, tidyLabelValue } from '../src/utils/repeatedBlocks.js';
import { lintFiles, lintCounts, lintRepairMessage } from '../src/utils/directionLint.js';

// 6E · E-C: el texto REAL del folleto y de Servicios de Priority (pdftotext, UTF-8).
const read = (n) => fs.readFileSync(new URL(`./fixtures/priority/${n}.txt`, import.meta.url), 'utf8');
const FOLLETO = read('folleto');
const SERVICIOS = read('servicios');
const AREAS = ['Salud', 'Ahorro, inversión y retiro', 'Auto', 'Vida', 'Hogar'];

test('E-C: el folleto (etiquetas en mayúsculas) y Servicios («Herramienta:») repiten el mismo molde de 5 áreas', () => {
  for (const [name, text] of [['folleto', FOLLETO], ['servicios', SERVICIOS]]) {
    const [b] = detectRepeatedBlocks([{ name, text }]);
    assert.ok(b, name);
    assert.equal(b.items.length, 5, name);
    assert.deepEqual(b.items.map((i) => i.titulo), AREAS, name);
    assert.deepEqual(b.fields.map((f) => f.key), ['titulo', 'frase', 'herramienta', 'detalle', 'que_cambia_para_ti'], name);
    assert.equal(b.fields.find((f) => f.highlight).key, 'que_cambia_para_ti', name);
  }
});

test('E-C: con los dos documentos sale UN bloque «Áreas» (el de más texto), con los textos idénticos al material', () => {
  const blocks = detectRepeatedBlocks([{ name: 'Folleto', text: FOLLETO }, { name: 'Servicios', text: SERVICIOS }]);
  assert.equal(blocks.length, 1);
  const [b] = blocks;
  assert.equal(b.name, 'Áreas');
  assert.equal(b.slug, 'areas');
  assert.equal(b.source, 'Servicios');
  const salud = b.items[0];
  assert.equal(salud.frase, 'Poder concentrarte en lo importante');
  assert.equal(salud.herramienta, 'seguro de gastos médicos mayores.');
  assert.equal(salud.que_cambia_para_ti.startsWith('cuando necesitas atención médica, no tienes que descifrar solo el funcionamiento de tu seguro.'), true);
  // Cada valor sale literal del texto (con los saltos de línea del PDF convertidos en espacios).
  const flat = SERVICIOS.replace(/\s+/g, ' ');
  for (const it of b.items) for (const v of Object.values(it)) assert.ok(flat.includes(v), `no está en el material: ${v.slice(0, 50)}`);
  // «Auto» trae basura de extracción («if if») entre la frase y la etiqueta: no estorba.
  assert.equal(b.items[2].titulo, 'Auto');
});

test('E-C: sin molde repetido no pasa nada (menos de 3 repeticiones, o un solo tipo de etiqueta)', () => {
  assert.deepEqual(detectRepeatedBlocks([{ name: 'x', text: 'Hola\n\nHerramienta: a.\n\nLo que cambia: b.\n\nOtro\n\nHerramienta: c.\n\nLo que cambia: d.' }]), []);
  assert.deepEqual(detectRepeatedBlocks([{ name: 'x', text: 'Un texto normal.\n\nOtro párrafo sin etiquetas.' }]), []);
  assert.deepEqual(detectRepeatedBlocks([]), []);
});

test('E-C: el generador escribe src/data/areas.ts idéntico, con la imagen que coincide con el nombre del archivo', () => {
  const [b] = detectRepeatedBlocks([{ name: 'Folleto', text: FOLLETO }, { name: 'Servicios', text: SERVICIOS }]);
  const uploads = [
    { name: 'salud.webp', url: 'https://x/salud.webp', roles: ['illustration'] },
    { name: 'ahorro.webp', url: 'https://x/ahorro.webp', roles: ['illustration'] },
    { name: 'priority-logo.webp', url: 'https://x/logo.webp', roles: ['logo'] },
  ];
  const { path, content } = blocksTs(b, uploads);
  assert.equal(path, 'src/data/areas.ts');
  assert.match(content, /export const areas: AreasItem\[\]/);
  assert.match(content, /export const areasFields = /);
  // Se puede leer de vuelta: los valores son los mismos.
  const json = content.slice(content.indexOf('export const areas: AreasItem[] = ') + 'export const areas: AreasItem[] = '.length, content.lastIndexOf(';'));
  const back = JSON.parse(json);
  assert.deepEqual(back.map((i) => i.titulo), AREAS);
  // A6: solo los campos que salen de «Etiqueta: texto» cambian (mayúscula inicial y punto final de etiqueta corta); título, frase y detalle quedan tal cual.
  const labelKeys = b.fields.filter((f) => f.kind === 'label').map((f) => f.key);
  assert.deepEqual(back.map(({ id, image, ...rest }) => rest), b.items.map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, labelKeys.includes(k) ? tidyLabelValue(v) : v]))));
  assert.equal(back[0].herramienta, 'Seguro de gastos médicos mayores');
  assert.match(back[0].que_cambia_para_ti, /^Cuando necesitas atención médica/);
  assert.match(content, /Textos del cliente; solo se ajusta la mayúscula inicial y el punto final al separar etiquetas./);
  assert.equal(back[0].image, 'https://x/salud.webp');
  assert.equal(back[1].image, 'https://x/ahorro.webp');
  assert.equal(back[2].image, null); // ningún archivo se llama «auto»
  assert.equal(imageForItem('Vida', uploads), null);
});

test('E-C: DESIGN.md lleva el contrato del bloque editorial y se puede leer de vuelta', () => {
  const [b] = detectRepeatedBlocks([{ name: 'Folleto', text: FOLLETO }, { name: 'Servicios', text: SERVICIOS }]);
  const md = blocksMarkdown([b]);
  assert.match(md, /^## Repeating blocks/);
  assert.match(md, /★ highlight/);
  assert.match(md, /CLOSED accordion/);
  assert.match(md, /PreselectLink/);
  const parsed = parseBlocks(`# D\n\n${md}\n## Otra\n`);
  assert.deepEqual(parsed.map((p) => [p.slug, p.exportName, p.count]), [['areas', 'areas', 5]]);
  assert.deepEqual(parsed[0].fields, ['titulo', 'frase', 'herramienta', 'detalle', 'que_cambia_para_ti']);
  assert.equal(blocksMarkdown([]), '');
});

test('E-C lint: una sección que no importa los datos (y escribe los títulos a mano) se rechaza; la que los importa pasa', () => {
  const [b] = detectRepeatedBlocks([{ name: 'Servicios', text: SERVICIOS }, { name: 'Folleto', text: FOLLETO }]);
  const design = `- **Art direction:** warm-institutional@1\n\n${blocksMarkdown([b])}`;
  const data = blocksTs(b, []);
  const painted = `import { areas, areasFields } from '@/data/areas';\nexport default function AreasSection() { return <section>{areas.map((a) => <article key={a.id}>{areasFields.map((f) => <p key={f.key}>{(a as Record<string, string>)[f.key]}</p>)}</article>)}</section>; }`;
  const handmade = `export default function AreasSection() { return <section><h3>Salud</h3><h3>Auto</h3><h3>Vida</h3><h3>Hogar</h3></section>; }`;
  const ok = new Map([['DESIGN.md', design], [data.path, data.content], ['src/components/sections/AreasSection.tsx', painted]]);
  assert.deepEqual(blockViolations(ok, design), []);
  const bad = new Map([['DESIGN.md', design], [data.path, data.content], ['src/components/sections/AreasSection.tsx', handmade]]);
  const v = blockViolations(bad, design);
  assert.equal(v.length, 1);
  assert.equal(v[0].rule, 'block-data');
  assert.equal(lintCounts(lintFiles(bad).violations)['block-data'], 1);
  assert.match(lintRepairMessage({ rule: 'block-data' }), /@\/data\//);
  // Nadie lo importa y tampoco lo reescribe: igual se avisa (el bloque no se pinta).
  const none = new Map([['DESIGN.md', design], [data.path, data.content], ['src/pages/Index.tsx', 'export default () => <main />;']]);
  assert.equal(blockViolations(none, design).length, 1);
  // Sin bloques en DESIGN.md no se vigila nada.
  assert.deepEqual(blockViolations(bad, '- **Art direction:** warm-institutional@1\n'), []);
});
