import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedHeroForms, chooseHeroForms, resolveHeroForm, parseHeroForm, setHeroForm, heroFormLine, allowedFromDesign, detectHeroForm, HERO_FORM_IDS } from '../src/utils/heroForms.js';
import { compositionMarkdown, parseComposition } from '../src/utils/briefComposition.js';

// 2026-10-28 — 6D-4b-1: formas de portada (tabla de permitidas, elección entre dos propuestas, detección).
const wide = { url: 'https://x/a.jpg', width: 2400, height: 1200, roles: [] };
const small = { url: 'https://x/b.jpg', width: 900, height: 600, roles: [] };
const tall = { url: 'https://x/c.jpg', width: 1200, height: 1800, roles: [] };
const cutout = { url: 'https://x/d.png', width: 1000, height: 1000, roles: ['product'] };

test('allowedHeroForms: foto del cliente → ancho completo solo con foto horizontal de 1600 px o más; a un lado siempre que haya foto', () => {
  assert.deepEqual(allowedHeroForms({ protagonist: 'client_photo', photos: [wide] }), ['full_bleed', 'side_photo', 'sentence_strip']);
  assert.deepEqual(allowedHeroForms({ protagonist: 'client_photo', photos: [small] }), ['side_photo']);
  assert.deepEqual(allowedHeroForms({ protagonist: 'client_photo', photos: [tall] }), ['side_photo']);
});

test('allowedHeroForms: producto recortado solo con foto «product» en PNG/WebP; objeto al centro sin producto sin fondo nunca sale', () => {
  assert.deepEqual(allowedHeroForms({ protagonist: 'product', photos: [cutout] }), ['cutout_on_color', 'side_photo']);
  const jpg = { url: 'https://x/e.jpg', roles: ['product'] };
  assert.ok(!allowedHeroForms({ protagonist: 'product', photos: [jpg] }).includes('cutout_on_color'));
  assert.ok(!allowedHeroForms({ protagonist: 'product', photos: [] }).includes('cutout_on_color'));
});

test('allowedHeroForms: la herramienta es la herramienta funcionando (formulario o catálogo), no una captura', () => {
  assert.deepEqual(allowedHeroForms({ protagonist: 'the_tool', functionKind: 'lead_form' }), ['tool']);
  assert.deepEqual(allowedHeroForms({ protagonist: 'the_tool', functionKind: 'catalog' }), ['tool']);
  assert.ok(!allowedHeroForms({ protagonist: 'the_tool', functionKind: 'whatsapp_order' }).includes('tool'));
});

test('allowedHeroForms: sin material hay 3 formas de texto (no una sola); el logo es solo respaldo de texto; la intro solo si la firma la declara', () => {
  assert.deepEqual(allowedHeroForms({ protagonist: 'big_text' }), ['big_text', 'headline_with_offer', 'color_block', 'index_list', 'quiet_column']);
  assert.deepEqual(allowedHeroForms({ protagonist: 'logo' }), ['big_text', 'headline_with_offer', 'color_block', 'index_list', 'quiet_column']);
  assert.deepEqual(allowedHeroForms({ protagonist: 'product', photos: [] }), ['big_text', 'headline_with_offer', 'color_block', 'index_list', 'quiet_column']);
  assert.ok(allowedHeroForms({ protagonist: 'big_text', kitPiece: 'firma/Intro' }).includes('intro'));
  assert.ok(!allowedHeroForms({ protagonist: 'big_text', kitPiece: 'firma/Grain' }).includes('intro'));
  assert.ok(!allowedHeroForms({ protagonist: 'client_photo', photos: [wide] }).includes('intro'));
});

test('chooseHeroForms: las dos propuestas usan formas distintas cuando hay 2 o más permitidas', () => {
  const allowed = ['big_text', 'headline_with_offer', 'color_block'];
  assert.deepEqual(chooseHeroForms(allowed, ['big_text', 'color_block']).forms, ['big_text', 'color_block']);
  const same = chooseHeroForms(allowed, ['big_text', 'big_text']);
  assert.notEqual(same.forms[0], same.forms[1]);
  assert.deepEqual(same.changed, [false, true]);
  // Con una sola permitida no hay de dónde sacar otra.
  assert.deepEqual(chooseHeroForms(['tool'], ['tool', 'tool']).forms, ['tool', 'tool']);
});

test('chooseHeroForms: una forma no permitida se cambia por la permitida que NO tiene la otra propuesta (no siempre la primera)', () => {
  const allowed = ['full_bleed', 'side_photo'];
  // La IA eligió «tool» (no permitida) para la 1.ª y full_bleed para la 2.ª → la 1.ª toma side_photo, no la primera de la lista.
  assert.deepEqual(chooseHeroForms(allowed, ['tool', 'full_bleed']).forms, ['side_photo', 'full_bleed']);
  assert.deepEqual(chooseHeroForms(allowed, ['side_photo', 'cutout_on_color']).forms, ['side_photo', 'full_bleed']);
  assert.deepEqual(chooseHeroForms(allowed, ['x', 'y']).forms, ['full_bleed', 'side_photo']);
  assert.deepEqual(chooseHeroForms(allowed, [undefined, null]).changed, [true, true]);
});

test('resolveHeroForm: si la elegida dejó de estar permitida (cambiaron las fotos) toma la que no usa la otra', () => {
  assert.equal(resolveHeroForm('side_photo', ['full_bleed', 'side_photo'], null), 'side_photo');
  assert.equal(resolveHeroForm('cutout_on_color', ['side_photo', 'big_text'], 'side_photo'), 'big_text');
  assert.equal(resolveHeroForm('cutout_on_color', ['side_photo'], 'side_photo'), 'side_photo');
});

test('DESIGN.md: la línea Hero form se escribe, se lee y se corrige', () => {
  const md = `# x\n## Composition\n${heroFormLine('big_text')}\n- other\n`;
  assert.equal(parseHeroForm(md), 'big_text');
  assert.equal(parseHeroForm('# sin composición'), null);
  assert.equal(parseHeroForm('- **Hero form:** inventada — x'), null);
  const fixed = setHeroForm(md, 'color_block');
  assert.equal(parseHeroForm(fixed), 'color_block');
  assert.match(fixed, /- other/);
});

test('allowedFromDesign: lee protagonista, función y firma de DESIGN.md', () => {
  const comp = parseComposition({
    protagonist: { kind: 'the_tool', why: 'es una app' }, signature: null, function: { kind: 'lead_form', area: null }, later: [], sections: [],
  });
  assert.deepEqual(allowedFromDesign(compositionMarkdown(comp)), ['tool']);
  assert.deepEqual(allowedFromDesign('# viejo'), ['big_text', 'headline_with_offer', 'color_block', 'index_list', 'quiet_column']);
});

test('detectHeroForm: reconoce las formas por sus señales y dice null cuando no puede', () => {
  const sec = (inner, cls = '') => `export default function Hero(){ return (<section className="${cls}">${inner}</section>); }`;
  assert.equal(detectHeroForm(sec('<BrandPhoto src="a" className="absolute inset-0 object-cover" /><h1>Hola</h1>')), 'full_bleed');
  assert.equal(detectHeroForm(sec('<div className="grid md:grid-cols-2"><h1>Hola</h1><BrandPhoto src="a" /></div>')), 'side_photo');
  assert.equal(detectHeroForm(sec('<div className="bg-primary p-12"><h1>Hola</h1><BrandPhoto src="a" className="object-contain" /></div>')), 'cutout_on_color');
  assert.equal(detectHeroForm(sec('<div className="bg-primary p-12"><h1>Hola</h1></div>')), 'color_block');
  assert.equal(detectHeroForm(sec('<div className="grid md:grid-cols-2"><h1>Hola</h1><ul><li>Pan</li></ul></div>')), 'headline_with_offer');
  assert.equal(detectHeroForm(sec('<h1>Hola</h1><a className="bg-primary px-6 py-3">Pedir</a>')), 'big_text');
  assert.equal(detectHeroForm(sec('<h1>Hola</h1><form><input /></form>')), 'tool');
  assert.equal(detectHeroForm(`import Intro from '@/kits/firma/Intro'; ${sec('<h1>Hola</h1>')}`), 'intro');
  assert.equal(detectHeroForm(sec('<BrandPhoto src="a" /><h1>Hola</h1>')), null);
  assert.equal(detectHeroForm(''), null);
  for (const f of HERO_FORM_IDS) assert.ok(typeof f === 'string');
});
