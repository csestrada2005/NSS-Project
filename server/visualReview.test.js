import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileFiles, instrumentSource } from './compiler.js';

// Revisión visual (bloque O-A, 2026-10-15). Lo que corre en el navegador se
// probó en Chrome real con un sitio de prueba (evidencia en QUEUE.md); aquí,
// el contrato: dónde se inyecta, cómo un hallazgo llega a archivo:línea y qué
// se repara.

test('el compilador da la línea de cada data-oid (para llegar a archivo:línea)', () => {
  const src = 'export default () => (\n  <section>\n    <h2>Hola</h2>\n    <Foo />\n    <p>x</p>\n  </section>\n);\n';
  const r = instrumentSource(src, 'src/Hero');
  assert.equal(r.count, 3);
  assert.deepEqual(r.lines, [2, 3, 5]);
});

test('compileFiles devuelve oidLines y el bundle trae el modo medición de framer-motion', async () => {
  const r = await compileFiles({
    'src/main.tsx': "import { createRoot } from 'react-dom/client';\nimport { motion } from 'framer-motion';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<motion.div initial={{ opacity: 0 }} whileInView={{ opacity: 1 }}><App /></motion.div>);\n",
    'src/App.tsx': 'export default function App() {\n  return <main>\n    <h1>Hola</h1>\n  </main>;\n}\n',
  });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.oidLines['src/App'], [2, 3]);
  assert.equal(r.oidMap['src/App'], 'src/App.tsx');
  assert.match(r.html, /window\.__WYRD_MEASURE__\)\s*\{\s*MotionGlobalConfig\.skipAnimations = true/);
});

const oidMap = { 'src/components/sections/Hero': 'src/components/sections/Hero.tsx', 'src/kits/escena/ScrollScenes': 'src/kits/escena/ScrollScenes.tsx', 'src/components/layout/Header': 'src/components/layout/Header.tsx' };
const oidLines = { 'src/components/sections/Hero': [10, 14, 22], 'src/kits/escena/ScrollScenes': [5], 'src/components/layout/Header': [7] };
import { buildLintRun } from './lintRuns.js';

test('métrica: forge_lint_runs acepta la fila visual con las piezas de kit y su versión', () => {
  const r = buildLintRun('p1', { direction: 'dark-cinematic@1', lane: 'visual', found: { 'text-clipped': 1, 'kit-escena-scrollscenes-1.1.0': 1 }, autoFixed: 0, repaired: 1, remaining: {} });
  assert.equal(r.error, undefined);
  assert.equal(r.row.lane, 'visual');
  assert.equal(buildLintRun('p1', { direction: 'none@0', lane: 'otra', found: {}, autoFixed: 0, repaired: 0, remaining: {} }).error, 'bad_direction_or_lane');
  assert.equal(buildLintRun('p1', { direction: 'none@0', lane: 'visual', found: { 'MAL DATO': 1 }, autoFixed: 0, repaired: 0, remaining: {} }).error, 'bad_counts');
});

test('F3: date-fns (y sus subrutas) se compila desde el paquete instalado, sin CDN', async () => {
  const r = await compileFiles({
    'src/main.tsx': "import { format } from 'date-fns';\nimport { es } from 'date-fns/locale';\nimport { addDays } from 'date-fns/addDays';\ndocument.title = format(addDays(new Date(0), 1), 'PPPP', { locale: es });\n",
  });
  assert.equal(r.error, undefined);
  assert.doesNotMatch(r.html, /esm\.sh/);
  assert.match(r.html, /node_modules\/date-fns\/format\.js/);
});
