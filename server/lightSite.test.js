import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintFiles, lintCounts, darkBlocks, lintRepairMessage } from '../src/utils/directionLint.js';
import { applyLightArt, lightArtCss, lightBgPhotos } from '../src/utils/lightArt.js';
import { clientPhotosBlock, parseClientPhotos, LIGHT_BG_MARK } from '../src/utils/clientPhotos.js';
import { seedMaterialUploads, DARK_LOGO_NOTE } from '../src/utils/materialRoles.js';
import { IMAGE_READER_SYSTEM, DOCUMENT_READER_SYSTEM } from '../src/utils/attachmentsNote.js';

// 6E · E-B: sitio claro con pocos bloques oscuros, ilustraciones con fondo blanco sin cuadros, logo claro.
const PALETTE = (bg, primary) => [
  '| Token | HSL |', '| --- | --- |',
  `| \`--brand-bg\` | \`${bg}\` |`, '| `--brand-fg` | `210 40% 10%` |', `| \`--brand-primary\` | \`${primary}\` |`,
  '| `--brand-accent` | `192 76% 63%` |', '| `--brand-muted` | `210 20% 55%` |',
].join('\n');
const design = (bg, extra = '') => `- **Art direction:** warm-institutional@1\n${PALETTE(bg, '202 69% 10%')}\n${extra}\n`;
const section = (cls) => `export default function S() { return <section className="${cls}"><h2>x</h2></section>; }\n`;

const URL_SALUD = 'https://x.supabase.co/storage/v1/object/public/p/salud.webp';
const upload = (over = {}) => ({ assetId: 'a1', url: URL_SALUD, name: 'salud.webp', width: 800, height: 600, roles: ['illustration'], note: '', ...over });

test('E-B lint: en un sitio CLARO, más de 2 bloques oscuros es violación (el 3.º y siguientes); con 2 no', () => {
  const dark = 'bg-[hsl(var(--primary))] text-white py-16';
  const make = (n) => new Map([
    ['DESIGN.md', design('0 0% 100%')],
    ...Array.from({ length: n }, (_, i) => [`src/components/sections/S${i}.tsx`, section(dark)]),
  ]);
  assert.equal(lintCounts(lintFiles(make(2)).violations)['dark-blocks'], undefined);
  assert.equal(lintCounts(lintFiles(make(4)).violations)['dark-blocks'], 2);
  assert.match(lintRepairMessage({ rule: 'dark-blocks' }), /LIGHT base and at most 2 dark blocks/);
});

test('E-B lint: el pie cuenta; una sección clara, o con el color de marca claro, no; un sitio OSCURO no se vigila', () => {
  const files = new Map([
    ['DESIGN.md', design('0 0% 100%')],
    ['src/components/layout/Footer.tsx', '<footer className="bg-primary text-white" />'],
    ['src/components/sections/A.tsx', section('bg-[hsl(var(--brand-bg))]')],
    ['src/components/sections/B.tsx', section('bg-[hsl(var(--primary)/0.2)]')], // transparente: no es un bloque oscuro
  ]);
  assert.equal(darkBlocks(files, files.get('DESIGN.md')).length, 1);
  assert.equal(darkBlocks(files, design('210 60% 7%')).length, 0);
});

test('E-B: una ilustración con fondo blanco en sitio CLARO se funde (multiply); en un sitio OSCURO va sobre un panel claro', () => {
  const photos = clientPhotosBlock([upload({ lightBg: true })]);
  assert.ok(photos.includes(`${LIGHT_BG_MARK} `));
  assert.deepEqual(lightBgPhotos(photos).map((p) => p.url), [URL_SALUD]);
  const css = (bg) => new Map([['DESIGN.md', design(bg, photos)], ['src/index.css', '@tailwind base;\n']]);
  const light = applyLightArt(css('0 0% 100%')).get('src/index.css');
  assert.match(light, /img\[src\*="salud\.webp"\] \{ mix-blend-mode: multiply;/);
  const dark = applyLightArt(css('210 60% 7%')).get('src/index.css');
  assert.match(dark, /img\[src\*="salud\.webp"\] \{ background: #fff; padding: 0\.75rem;/);
  // idempotente, y se quita si ya no hay imágenes marcadas
  const again = new Map([...css('0 0% 100%'), ['src/index.css', light]]);
  assert.equal(applyLightArt(again).size, 0);
  const none = new Map([['DESIGN.md', design('0 0% 100%')], ['src/index.css', light]]);
  assert.equal(applyLightArt(none).get('src/index.css').includes('wyrd:light-art'), false);
  assert.equal(lightArtCss(design('0 0% 100%')), '');
});

test('E-B: la marca [fondo-claro] sobrevive al viaje por DESIGN.md y una imagen sin marca no genera nada', () => {
  const block = clientPhotosBlock([upload({ lightBg: true }), upload({ assetId: 'a2', url: URL_SALUD.replace('salud', 'foto'), name: 'foto.webp' })]);
  const parsed = parseClientPhotos(block);
  assert.equal(parsed.filter((p) => p.note.includes(LIGHT_BG_MARK)).length, 1);
});

test('E-B: el dueño/el navegador marcan lightBg (menos en un logo); un logo FOR: dark lleva su nota y uno FOR: light no', () => {
  const material = [
    { id: 'i1', kind: 'image', original_name: 'salud.webp', public_url: URL_SALUD, mime_type: 'image/webp' },
    { id: 'l1', kind: 'image', original_name: 'logo-claro.png', public_url: 'https://x/logo-claro.png', mime_type: 'image/png' },
    { id: 'l2', kind: 'image', original_name: 'logo-oscuro.png', public_url: 'https://x/logo-oscuro.png', mime_type: 'image/png' },
  ];
  const readings = new Map([
    ['i1', 'Dibujo.\nFOR: light\nKIND: illustration\nALT: salud'],
    ['l1', 'Logo blanco.\nFOR: dark\nKIND: logo\nALT: marca'],
    ['l2', 'Logo azul.\nFOR: light\nKIND: logo\nALT: marca'],
  ]);
  const seeded = seedMaterialUploads(material, { i1: { role: 'auto', lightBg: true }, l1: { role: 'auto', lightBg: true } }, readings);
  const by = Object.fromEntries(seeded.map((u) => [u.assetId, u]));
  assert.equal(by.i1.lightBg, true);
  assert.equal(by.l1.lightBg, undefined); // un logo conserva sus colores: no se funde
  assert.equal(by.l1.note, DARK_LOGO_NOTE);
  assert.equal(by.l2.note, '');
});

test('E-B: el lector anota el fondo de cada imagen (FOR) y el tono de cada documento (TONE)', () => {
  assert.match(IMAGE_READER_SYSTEM, /"FOR: dark"/);
  assert.match(DOCUMENT_READER_SYSTEM, /"TONE: light" or "TONE: dark"/);
  // KIND y ALT siguen siendo las dos últimas líneas
  assert.match(IMAGE_READER_SYSTEM, /Second to last line exactly "KIND/);
});
