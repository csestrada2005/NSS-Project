import { test } from 'node:test';
import assert from 'node:assert/strict';
import { componentChain, crashLocation, describeFinding, findingsToRepairs, isSevere, measureHead, REPAIRABLE, compareMeasurements } from '../src/utils/visualMeasure.js';

// Bloque D (2026-10-18, Samuel): una página caída nunca pasa como "0 hallazgos".
// Fixture: el componentStack REAL que dio Chrome con la página caída de 5f580031.

const STACK = '\n    at BrandPhoto (about:srcdoc:38595:25)\n    at div\n    at article\n    at ProductRow (about:srcdoc:41843:25)\n    at div\n    at StaggerChildren (about:srcdoc:41740:5)\n    at section\n    at CatalogSection (about:srcdoc:41767:95)\n    at Index\n    at App\n    at PreviewErrorBoundary (about:srcdoc:42297:7)';
const crash = { kind: 'page-crash', owner: null, vp: 'laptop', text: 'src.includes is not a function', detail: { message: 'src.includes is not a function', componentStack: STACK, empty: false } };
const files = new Map([
  ['src/kits/escena/BrandPhoto.tsx', 'export function BrandPhoto() { return null; }'],
  ['src/components/motion/StaggerChildren.tsx', 'export function StaggerChildren() { return null; }'],
  ['src/components/sections/CatalogSection.tsx', "import x from 'y';\n\nfunction ProductRow() { return null; }\nexport function CatalogSection() { return null; }"],
  ['src/App.tsx', 'export default function App() { return null; }'],
]);

test('la copia de medición guarda el aviso de error en vez de tragárselo', () => {
  const head = measureHead('laptop', 'x');
  assert.match(head, /window\.__WYRD_CRASH__=\[\]/);
  assert.match(head, /preview-runtime-error/);
  assert.match(head, /unhandledrejection/);
});

test('cadena de componentes y archivo: el más interno definido en el SITIO (no en kits)', () => {
  assert.deepEqual(componentChain(STACK).slice(0, 5), ['BrandPhoto', 'ProductRow', 'StaggerChildren', 'CatalogSection', 'Index']);
  assert.deepEqual(crashLocation(crash, files), { path: 'src/components/sections/CatalogSection.tsx', line: 3 });
  // Pantalla en blanco sin cadena: la entrada de la app.
  assert.deepEqual(crashLocation({ ...crash, detail: { empty: true, componentStack: '' } }, files), { path: 'src/App.tsx', line: null });
});

test('es grave y reparable (también con origen en un kit); la reparación nombra el error y la cadena', () => {
  assert.ok(REPAIRABLE.includes('page-crash'));
  assert.equal(isSevere({ ...crash, kit: 'escena/BrandPhoto' }), true);
  const [r] = findingsToRepairs([crash], {}, {}, { files });
  assert.equal(r.file, 'src/components/sections/CatalogSection.tsx');
  assert.match(r.message, /^Visual review \(page-crash\): The page CRASHES while rendering: "src\.includes is not a function"/);
  assert.match(r.message, /BrandPhoto > ProductRow/);
  assert.match(describeFinding(crash).es, /la página se cae: "src\.includes is not a function" \(en BrandPhoto › ProductRow › StaggerChildren\)/);
});

test('arreglarla cuenta como mejora (antes 1 caída, después 0)', () => {
  const loc = () => ({ path: 'src/components/sections/CatalogSection.tsx' });
  assert.equal(compareMeasurements([crash], [], loc, loc).improved, true);
});
