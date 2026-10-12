import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeApostrophesInLine, planApostropheFix } from '../src/utils/apostropheFix.js';
import { groupCompileErrors } from '../src/utils/groupCompileErrors.js';
import { compileFiles } from './compiler.js';

// ---------------------------------------------------------------------------
// 2026-10-09 (Vertigo): `title: 'Earth's last frontier'` en
// src/data/expeditions.ts rompió la compilación y Haiku reescribió el archivo
// entero. Ahora: una barra por apóstrofo, sin modelo, y el resto del archivo
// idéntico. Los errores salen del compilador REAL.
// ---------------------------------------------------------------------------

const MAIN = "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\n" +
  "ReactDOM.createRoot(document.getElementById('root')).render(<App />);\n";
const APP = "import { expeditions } from './data/expeditions';\n" +
  "export default function App() { return <p>{expeditions[0].title}</p>; }\n";
const EXPEDITIONS = [
  'export const expeditions = [',
  "  { id: 1, title: 'Earth's last frontier', days: 12 },",
  "  { id: 2, title: 'Into the ice', days: 9 },",
  "  { id: 3, title: 'The guide's notes', note: 'It\\'s cold' },",
  '];',
  '',
].join('\n');

const project = (expeditions, app = APP) => new Map([
  ['src/main.tsx', MAIN],
  ['src/App.tsx', app],
  ['src/data/expeditions.ts', expeditions],
]);

async function batchesOf(files) {
  const failed = await compileFiles(Object.fromEntries(files));
  assert.ok(failed.error, 'el proyecto debe fallar al compilar');
  return groupCompileErrors(failed.errorDetailList, (p) => files.get(p));
}

test('caso Vertigo: arregla todas las líneas del archivo sin modelo, y compila', async () => {
  const files = project(EXPEDITIONS);
  const [batch, ...rest] = await batchesOf(files);
  assert.equal(rest.length, 0);
  const fix = planApostropheFix(batch, files);
  assert.ok(fix, 'debe haber arreglo sin modelo');
  assert.deepEqual(fix.fixes, ['src/data/expeditions.ts:2 apóstrofo', 'src/data/expeditions.ts:4 apóstrofo']);
  assert.equal(fix.files.get('src/data/expeditions.ts'), [
    'export const expeditions = [',
    "  { id: 1, title: 'Earth\\'s last frontier', days: 12 },",
    "  { id: 2, title: 'Into the ice', days: 9 },",
    "  { id: 3, title: 'The guide\\'s notes', note: 'It\\'s cold' },",
    '];',
    '',
  ].join('\n'));
  // Nada más cambia.
  assert.equal(fix.files.get('src/App.tsx'), APP);
  const green = await compileFiles(Object.fromEntries(fix.files));
  assert.equal(green.error, undefined, green.error);
});

test('el texto visible de JSX no se toca (ahí la barra se vería)', () => {
  assert.equal(escapeApostrophesInLine("      <p>Don't worry, we're here</p>"), null);
  assert.equal(escapeApostrophesInLine("      <p>Don't</p>"), null);
  assert.equal(escapeApostrophesInLine('  title: "Earth\'s last",'), null);
});

test('una línea que ya cuadra o sin apóstrofo entre letras no se toca', () => {
  assert.equal(escapeApostrophesInLine("  title: 'Into the ice',"), null);
  assert.equal(escapeApostrophesInLine("  title: 'It\\'s cold',"), null);
  assert.equal(escapeApostrophesInLine("  title: 'unterminated,"), null);
});

test('un error de otro tipo o sin línea sigue al modelo', () => {
  const files = project(EXPEDITIONS);
  const other = { errors: [{ message: 'No matching export in "src/x.ts" for import "Y"', file: 'src/x.ts', line: 1 }] };
  assert.equal(planApostropheFix(other, files), null);
  const noLine = { errors: [{ message: 'Expected "}" but found "s"', file: 'src/data/expeditions.ts', line: null }] };
  assert.equal(planApostropheFix(noLine, files), null);
  // La línea señalada no es de apóstrofo: no se adivina.
  const wrongLine = { errors: [{ message: 'Expected "}" but found "s"', file: 'src/data/expeditions.ts', line: 3 }] };
  assert.equal(planApostropheFix(wrongLine, files), null);
});

test('un archivo restaurado no se toca', async () => {
  const files = project(EXPEDITIONS);
  const [batch] = await batchesOf(files);
  assert.equal(planApostropheFix(batch, files, ['src/data/expeditions.ts']), null);
});
