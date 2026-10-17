import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIT_PIECES, FIRMA_BY_DIRECTION, KIT_MANIFEST_PATH } from '../src/services/kits/catalog.js';
import {
  kitHash, materializeKits, readKitManifest, rebuildKitManifest, offeredKitPieces, buildKitContractsNote, designDirectionOf,
} from '../src/utils/kitMaterialize.js';

// Kits (2026-10-14, Fase 1): diseño revisado con los puntos de Samuel.
const byId = new Map(KIT_PIECES.map((p) => [p.id, p]));
const piece = (id) => byId.get(id);
const LAYOUT = "import { Grain } from '@/kits/firma/Grain';\nexport default function Layout() { return <Grain />; }\n";
const run = (entries) => materializeKits(new Map(entries), KIT_PIECES, KIT_MANIFEST_PATH);

test('sólo se copia lo que el código importa, con sus dependencias en cadena', () => {
  const r = run([['src/components/layout/Layout.tsx', LAYOUT]]);
  assert.deepEqual(r.added.sort(), ['src/kits/firma/Grain.tsx', 'src/kits/firma/usePrefersReducedMotion.ts']);
  assert.equal(r.files.get('src/kits/firma/Grain.tsx'), piece('firma/Grain').content);
  assert.ok(!r.files.has('src/kits/firma/Intro.tsx'));
  const m = readKitManifest(r.files, KIT_MANIFEST_PATH);
  assert.equal(m.pieces['firma/Grain'].status, 'installed');
  assert.equal(m.pieces['firma/Grain'].version, piece('firma/Grain').version);
});

test('imports relativos, dinámicos y de sólo tipos también cuentan', () => {
  const r = run([
    ['src/pages/Index.tsx', "const Intro = () => import('../kits/firma/Intro');\nimport type { } from '@/kits/firma/MonoLabel';\n"],
  ]);
  assert.ok(r.added.includes('src/kits/firma/Intro.tsx'));
  assert.ok(r.added.includes('src/kits/firma/MonoLabel.tsx'));
});

test('sin imports de kit, no hay manifiesto ni copias', () => {
  const r = run([['src/App.tsx', 'export default 1']]);
  assert.deepEqual(r.added, []);
  assert.ok(!r.files.has(KIT_MANIFEST_PATH));
});

test('personalizada: estaba instalada y su huella cambió → no se pisa', () => {
  const first = run([['src/components/layout/Layout.tsx', LAYOUT]]);
  const edited = new Map(first.files);
  edited.set('src/kits/firma/Grain.tsx', piece('firma/Grain').content.replace('0.04', '0.07'));
  const r = materializeKits(edited, KIT_PIECES, KIT_MANIFEST_PATH);
  assert.deepEqual(r.customized, ['src/kits/firma/Grain.tsx']);
  assert.match(r.files.get('src/kits/firma/Grain.tsx'), /0\.07/);
  assert.equal(readKitManifest(r.files, KIT_MANIFEST_PATH).pieces['firma/Grain'].status, 'customized');
});

test('conflicto: no estaba en el manifiesto y en esa ruta hay otra cosa → se registra y no se toca', () => {
  const r = run([['src/components/layout/Layout.tsx', LAYOUT], ['src/kits/firma/Grain.tsx', 'export const Grain = () => null;']]);
  assert.deepEqual(r.conflicts, ['src/kits/firma/Grain.tsx']);
  assert.equal(r.files.get('src/kits/firma/Grain.tsx'), 'export const Grain = () => null;');
  assert.equal(readKitManifest(r.files, KIT_MANIFEST_PATH).pieces['firma/Grain'].status, 'conflict');
});

test('manifiesto perdido o roto: se reconstruye por huella', () => {
  const first = run([['src/components/layout/Layout.tsx', LAYOUT]]);
  const broken = new Map(first.files);
  broken.set(KIT_MANIFEST_PATH, '{ no es json');
  const r = materializeKits(broken, KIT_PIECES, KIT_MANIFEST_PATH);
  assert.equal(readKitManifest(r.files, KIT_MANIFEST_PATH).pieces['firma/Grain'].status, 'installed');
  assert.deepEqual(r.added, []);
  assert.equal(rebuildKitManifest(new Map([['src/kits/firma/Grain.tsx', 'x']]), KIT_PIECES).pieces['firma/Grain'].status, 'conflict');
});

test('si el usuario quita el uso y el archivo, no vuelve; si sólo quita el archivo, se repone', () => {
  const first = run([['src/components/layout/Layout.tsx', LAYOUT]]);
  const noUse = new Map(first.files);
  noUse.set('src/components/layout/Layout.tsx', 'export default function Layout() { return null; }');
  noUse.delete('src/kits/firma/Grain.tsx');
  assert.deepEqual(materializeKits(noUse, KIT_PIECES, KIT_MANIFEST_PATH).added, []);
  const onlyFile = new Map(first.files);
  onlyFile.delete('src/kits/firma/Grain.tsx');
  assert.deepEqual(materializeKits(onlyFile, KIT_PIECES, KIT_MANIFEST_PATH).added, ['src/kits/firma/Grain.tsx']);
});

test('se ofrece según la dirección; WhatsApp sólo si el pedido lo menciona', () => {
  const files = new Map([['DESIGN.md', '- **Design direction:** dark-cinematic']]);
  const direction = designDirectionOf(files);
  assert.equal(direction, 'dark-cinematic');
  const offered = offeredKitPieces({ direction, request: 'Sitio con botón de WhatsApp', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION });
  assert.ok(offered.some((p) => p.id === 'firma/Intro'));
  assert.ok(offered.some((p) => p.id === 'whatsapp/WhatsAppButton'));
  const swiss = offeredKitPieces({ direction: 'minimal-swiss', request: 'Clínica', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION });
  assert.ok(!swiss.some((p) => p.id === 'firma/Intro' || p.id === 'whatsapp/WhatsAppButton'));
});

test('contratos: opcionales; instalada → su versión; personalizada → el archivo real; conflicto → no se ofrece', () => {
  const offered = [piece('firma/Grain'), piece('firma/Intro'), piece('firma/MonoLabel')];
  const fresh = buildKitContractsNote(offered, new Map(), KIT_MANIFEST_PATH, KIT_PIECES);
  assert.match(fresh, /OPTIONAL: use only the ones the brief and the request justify/);
  assert.match(fresh, /import \{ Intro \} from '@\/kits\/firma\/Intro' \(v1\.1\.0\)/);
  assert.match(fresh, /Do NOT use: Local businesses/);

  const custom = 'export function Grain() { return null } // mío';
  const files = new Map([
    ['src/kits/firma/Grain.tsx', custom],
    ['src/kits/firma/MonoLabel.tsx', 'otra cosa'],
    [KIT_MANIFEST_PATH, JSON.stringify({ version: 1, pieces: {
      'firma/Grain': { status: 'customized', hash: kitHash(custom) },
      'firma/MonoLabel': { status: 'conflict', hash: kitHash('otra cosa') },
    } })],
  ]);
  const note = buildKitContractsNote(offered, files, KIT_MANIFEST_PATH, KIT_PIECES);
  assert.match(note, /CUSTOMIZED in this project[\s\S]*\/\/ mío/);
  assert.doesNotMatch(note, /MonoLabel/);
  assert.equal(buildKitContractsNote([], files, KIT_MANIFEST_PATH, KIT_PIECES), '');
});

// El paso que "construye lo que falta" corre ANTES de verificar: debe reconocer
// las piezas de kit para no dejar que la IA escriba su propia versión.
import { findMissingModules } from '../src/utils/missingModules.js';
test('lo que falta por imports de kit se reconoce como pieza del catálogo (no lo escribe la IA)', () => {
  const bases = new Set(KIT_PIECES.map((p) => p.path.replace(/\.(tsx?|jsx?)$/, '')));
  const app = KIT_PIECES.map((p) => `import { x } from '${p.importPath}';`).join('\n');
  const missing = findMissingModules(new Map([['src/App.tsx', app]]), new Map());
  assert.equal(missing.length, KIT_PIECES.length);
  for (const m of missing) assert.ok(bases.has(m.path.replace(/\.(tsx?|jsx?)$/, '')), m.path);
});
