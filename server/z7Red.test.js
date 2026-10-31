import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enforceSheet, cleanAssetMarkup } from '../src/utils/sheetRefiner.js';
import { buildPending } from './pendingGeneration.js';

// 6D-Z/Z7 (2026-10-31): segunda generación de Priority, antes de «Tu Prompt». La ficha no lleva HTML ni URLs de las imágenes del cliente,
// los assets propios no son un contacto de terceros, «(Insertar…)» y «PDFs» no son nombres, y los papeles viajan con la espera.
const STORE = 'https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/d6585557-f6b4-4ac4-be1c-e4dcec38d2e8';
const img = (file, alt) => `<img src='${STORE}/8ace4a0a-${file}' alt='${alt}'>`;
const L = (t, o = 'archivo:Brief') => ({ t, o });
const base = (extra = {}) => ({ what: [], facts: [], rules: [], exact: [], structure: [], invented: [], never: [], pending: [], ...extra });

const MATERIAL = [
  'Priority Group. Bienestar para tu futuro.',
  'Cinco áreas: Salud, Ahorro, Auto, Vida y Hogar.',
  'Manual de identidad diseñado por Buró. Contacto de la agencia: hola@somosburo.mx',
  'Horario de atención: lunes a viernes.',
  'Correo: raymundoprior@prioritygroup.mx',
].join('\n');
const INPUT = { projectName: 'Priority', prompt: 'Landing de Priority, seguros para familias.', answers: [], material: MATERIAL };

const IMAGE_LINES = [
  `Logo del hero: ${img('priority-logo-horizontal-dark-bg.webp', 'Logotipo de Priority')}`,
  `Tarjeta Salud: ${img('ilustracion-salud.webp', 'Salud')}`,
  `Tarjeta Ahorro: ${img('ilustracion-ahorro.webp', 'Ahorro')}`,
  `Tarjeta Auto: ${img('ilustracion-auto.webp', 'Auto')}`,
  `Tarjeta Vida: ${img('ilustracion-vida.webp', 'Vida')}`,
  `Tarjeta Hogar: ${img('ilustracion-hogar.webp', 'Hogar')}`,
  `Pie: ${STORE}/8ace4a0a-priority-logo-horizontal-dark-bg.webp`,
];

test('Z7/1: las 7 líneas con <img src> o URL de asset se quedan, sin la URL', () => {
  const { sheet, report } = enforceSheet(base({ structure: [{ section: 'Inicio', lines: IMAGE_LINES.map((t) => L(t)) }] }), INPUT);
  assert.equal(sheet.structure[0].lines.length, 7);
  assert.equal(report.cleaned, 7);
  const all = JSON.stringify(sheet);
  assert.doesNotMatch(all, /https?:|<img|supabase/);
  assert.equal(sheet.structure[0].lines[0].t, 'Logo del hero: priority-logo-horizontal-dark-bg.webp');
  assert.equal(sheet.structure[0].lines[1].t, 'Tarjeta Salud: ilustracion-salud.webp');
});

test('Z7/2: cero Pendientes «¿Este contacto es tuyo?» con una URL de asset; la limpieza no es lo único que lo evita', () => {
  const { sheet } = enforceSheet(base({ structure: [{ section: 'Inicio', lines: IMAGE_LINES.map((t) => L(t)) }] }), INPUT);
  assert.equal(sheet.pending.filter((p) => /contacto es tuyo/i.test(p.t)).length, 0);
  // Aunque una URL de asset o de imagen llegue a la regla 4b (aparece en el material y no en el dominio del negocio), no es un contacto.
  const input = { ...INPUT, material: `${MATERIAL}\nVer ${STORE}/x/logo.webp y https://otro.com/foto.png` };
  const r = enforceSheet(base({ what: [L(`Imagen: ${STORE}/x/logo.webp`), L('Foto: https://otro.com/foto.png')] }), input);
  assert.equal(r.sheet.pending.filter((p) => /contacto es tuyo/i.test(p.t)).length, 0);
  assert.equal(r.sheet.what.length, 2);
});

test('Z7/2: hola@somosburo.mx sigue yendo a Pendientes', () => {
  const { sheet } = enforceSheet(base({ facts: [L('Correo: hola@somosburo.mx'), L('Correo: raymundoprior@prioritygroup.mx')] }), INPUT);
  assert.deepEqual(sheet.facts.map((l) => l.t), ['Correo: raymundoprior@prioritygroup.mx']);
  assert.ok(sheet.pending.some((p) => p.t === '¿Este contacto es tuyo? hola@somosburo.mx'));
});

test('Z7/3: «(Insertar logos…)» y «(PDFs…)» no se quitan por nombre propio', () => {
  const { sheet } = enforceSheet(base({ rules: [
    L('Sección de respaldo (Insertar los logotipos de aseguradoras con relación vigente).'),
    L('13. No enlazar ni exponer los archivos (PDFs de la marca) en el sitio.'),
  ] }), INPUT);
  assert.equal(sheet.rules.length, 2);
});

test('Z7/3: un nombre propio de verdad sigue sin pasar en una propuesta', () => {
  const { sheet } = enforceSheet(base({ what: [L('Aliados: Seguros Monterrey y GNP', 'propuesta')] }), INPUT);
  assert.equal(sheet.what.length, 0);
});

test('Z7/1: una regla «archivo:» que no está en el material pasa a «cliente» (si la dijo el dueño) o a «propuesta»', () => {
  const rule = '1. Landing page de una sola página, sin menú de navegación interno.';
  const propuesta = enforceSheet(base({ rules: [L(rule)] }), INPUT);
  assert.equal(propuesta.sheet.rules[0].o, 'propuesta');
  assert.equal(propuesta.report.relabeled, 1);
  const delDueno = enforceSheet(base({ rules: [L(rule)] }), { ...INPUT, prompt: 'Landing page de una sola página, sin menú de navegación interno.' });
  assert.equal(delDueno.sheet.rules[0].o, 'cliente');
  const delPdf = enforceSheet(base({ rules: [L(rule)] }), { ...INPUT, material: `${MATERIAL}\nLanding page de una sola página, sin menú de navegación interno.` });
  assert.equal(delPdf.sheet.rules[0].o, 'archivo:Brief');
  assert.equal(delPdf.report.relabeled, 0);
});

test('cleanAssetMarkup: nombre del archivo sin el prefijo del almacén; sin etiqueta src usa el alt', () => {
  assert.equal(cleanAssetMarkup(`a ${img('Mi%20foto.webp', 'x')} b`), 'a Mi foto.webp b');
  assert.equal(cleanAssetMarkup("sin src <img alt='Una familia'> fin"), 'sin src Una familia fin');
  assert.equal(cleanAssetMarkup('texto normal'), 'texto normal');
});

test('Z7/4: la espera se crea CON los papeles del paso 2 (validados), sin un PATCH aparte', () => {
  const proposal = { options: [{ id: 'a' }] };
  const uploads = [{ assetId: 'a1', url: `${STORE}/8ace4a0a-logo.webp`, name: 'logo.webp', width: 800, height: 200, roles: ['logo'], note: '' }];
  const ok = buildPending({ prompt: 'Landing', hints: {}, proposal, uploads });
  assert.deepEqual(ok.pending.uploads.map((u) => [u.assetId, u.roles]), [['a1', ['logo']]]);
  const sin = buildPending({ prompt: 'Landing', hints: {}, proposal });
  assert.equal('uploads' in sin.pending, false);
  const mal = buildPending({ prompt: 'Landing', hints: {}, proposal, uploads: [{ assetId: '', url: 'x' }] });
  assert.equal(mal.error, 'bad_uploads');
});
