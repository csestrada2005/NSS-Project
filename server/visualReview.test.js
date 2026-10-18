import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileFiles, instrumentSource } from './compiler.js';
import { injectMeasure, measureHead, locate, findingsToRepairs, describeFinding, findingCounts, visualTelemetry, REPAIRABLE } from '../src/utils/visualMeasure.js';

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

test('la copia de medición: bandera y estilos ANTES del bundle, script al final; la vista previa normal no cambia', () => {
  const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><script>/*bundle-head*/</script></head><body><div id="root"></div><script>/*bundle*/</script></body></html>';
  const out = injectMeasure(html, 'mobile', 'm1');
  assert.ok(out.indexOf('__WYRD_MEASURE__') < out.indexOf('/*bundle-head*/'), 'la bandera va antes que todo');
  assert.ok(out.lastIndexOf('wyrd-measure-result') > out.indexOf('/*bundle*/'), 'el script mide después del bundle');
  assert.match(out, /transition:none!important;animation:none!important/);
  assert.match(out, /\[data-oid\^="src\/kits\/firma\/Intro:"\]\{display:none!important\}/);
  assert.match(out, /window\.IntersectionObserver=IO/);
  // Celular: las consultas de puntero responden como un teléfono; laptop no las toca.
  assert.match(measureHead('mobile', 'x'), /pointer:\\s\*coarse/);
  assert.doesNotMatch(measureHead('laptop', 'x'), /matchMedia/);
  // Errores y rutas de la copia no llegan al Studio.
  // Bloque D: el reemplazo de window.parent GUARDA el aviso de error para la medición
  // (no lo manda al Studio: sólo sale el resultado de la medición, por M.parent).
  const head = measureHead('laptop', 'x');
  assert.match(head, /M\.parent=window\.parent;window\.__WYRD_MEASURE__=M;window\.__WYRD_CRASH__=\[\];try\{window\.parent=\{postMessage:function\(d\)\{/);
  assert.doesNotMatch(head, /M\.parent\.postMessage/);
  // El script de medición es JavaScript válido por sí solo.
  const script = out.slice(out.lastIndexOf('<script>') + 8, out.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(script));
  // Un "$" en el HTML no rompe la inyección.
  assert.match(injectMeasure('<html><head></head><body>$& $1</body></html>', 'laptop', 'z'), /<body>\$& \$1<script>/);
});

const oidMap = { 'src/components/sections/Hero': 'src/components/sections/Hero.tsx', 'src/kits/escena/ScrollScenes': 'src/kits/escena/ScrollScenes.tsx', 'src/components/layout/Header': 'src/components/layout/Header.tsx' };
const oidLines = { 'src/components/sections/Hero': [10, 14, 22], 'src/kits/escena/ScrollScenes': [5], 'src/components/layout/Header': [7] };

test('un hallazgo llega al archivo y la línea del SITIO; kits y primitivas no se reparan', () => {
  assert.deepEqual(locate('src/components/sections/Hero:2', oidMap, oidLines), { path: 'src/components/sections/Hero.tsx', line: 22 });
  assert.equal(locate('src/nope:0', oidMap, oidLines), null);
  const findings = [
    { kind: 'text-clipped', vp: 'laptop', owner: 'src/components/sections/Hero:1', text: 'Escanea y entra', detail: { px: 140, axis: 'y', container: 778 } },
    { kind: 'text-clipped', vp: 'mobile', owner: 'src/components/sections/Hero:1', text: 'Escanea y entra', detail: { px: 20, axis: 'y', container: 700 } },
    { kind: 'header-overlap', vp: 'laptop', owner: 'src/components/layout/Header:0', text: 'TRES PASOS.', detail: { headerHeight: 72 } },
    { kind: 'overflow-x', vp: 'mobile', owner: 'src/kits/escena/ScrollScenes:0', detail: { px: 40, width: 430, viewport: 390 } },
    { kind: 'contrast', vp: 'laptop', owner: 'src/components/sections/Hero:0', text: 'gris', detail: { ratio: 2.1, need: 4.5 } },
  ];
  const reps = findingsToRepairs(findings, oidMap, oidLines);
  assert.deepEqual(reps.map((r) => `${r.file}:${r.line}`), ['src/components/sections/Hero.tsx:14', 'src/components/layout/Header.tsx:7'],
    'el mismo elemento en laptop y celular va una vez; el kit y el contraste no van');
  assert.match(reps[0].message, /^Visual review \(text-clipped\): On a 1366×768 laptop, the text "Escanea y entra" is cut off: it goes 140px outside/);
  assert.match(reps[1].message, /header has no background/);
  // En una edición sólo se repara lo que tocó el pedido.
  assert.deepEqual(findingsToRepairs(findings, oidMap, oidLines, { onlyPaths: ['src/components/layout/Header.tsx'] }).map((r) => r.file), ['src/components/layout/Header.tsx']);
  const files = new Map([['src/components/sections/Hero.tsx', Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n')]]);
  assert.equal(findingsToRepairs(findings, oidMap, oidLines, { files })[0].lineText, 'line 14');
});

test('la medición en palabras: para la IA en inglés con números, para la consola en español', () => {
  const f = { kind: 'first-screen', vp: 'laptop', owner: 'x:0', text: 'Entra sin ticket', detail: { px: 140, what: 'headline', viewport: 768 } };
  assert.match(describeFinding(f).en, /the headline "Entra sin ticket" ends 140px below the first screen \(768px tall\)/);
  assert.equal(describeFinding(f).es, 'En laptop: el titular "Entra sin ticket" queda 140 px debajo de la primera pantalla');
  assert.match(describeFinding({ kind: 'overflow-x', vp: 'mobile', owner: 'x:0', detail: { px: 242, width: 600, viewport: 390 } }).en, /600px wide and goes 242px past the 390px screen/);
  assert.equal(describeFinding({ kind: 'contrast', vp: 'mobile', owner: 'x:0', text: 'gris', detail: { ratio: 1.59, need: 4.5 } }).en, '', 'el contraste no se pide reparar');
  assert.ok(!REPAIRABLE.includes('contrast'));
});

test('marca del pedido: [VISUAL:n->m], saltada, y nada si no hubo hallazgos reparables', () => {
  assert.equal(visualTelemetry({ found: { 'text-clipped': 2, contrast: 5 }, remaining: { 'text-clipped': 1 } }), ' [VISUAL:2->1]');
  assert.equal(visualTelemetry({ skipped: 'la pestaña no está visible', found: {}, remaining: {} }), ' [VISUAL:saltada]');
  assert.equal(visualTelemetry({ found: { contrast: 3 }, remaining: {} }), '');
  assert.equal(visualTelemetry(null), '');
  assert.deepEqual(findingCounts([{ kind: 'a' }, { kind: 'a' }, { kind: 'b' }]), { a: 2, b: 1 });
});

// Ajustes de Samuel (2026-10-15): kits, gravedad, "mejoró" por grupos, diferida y métrica.
import { isSevere, kitMetricKey, compareMeasurements, sameCode } from '../src/utils/visualMeasure.js';
import { buildLintRun } from './lintRuns.js';

test('origen kit: se registra y NO se repara en el sitio, salvo lo grave (contenido inaccesible)', () => {
  const leve = { kind: 'text-overlap', vp: 'laptop', owner: 'src/components/sections/Hero:0', kit: 'escena/ScrollScenes', text: 'a', detail: { otherText: 'b' } };
  const grave = { kind: 'text-clipped', vp: 'laptop', owner: 'src/components/sections/Hero:1', kit: 'escena/ScrollScenes', text: 'Escanea y entra', detail: { px: 140, size: 70, axis: 'y', container: 778 } };
  const pocoCortado = { ...grave, detail: { px: 10, size: 70, axis: 'y', container: 778 } };
  const boton = { kind: 'first-screen', vp: 'mobile', owner: 'src/components/sections/Hero:2', kit: 'escena/DeviceFrame', text: 'Descargar', detail: { px: 30, what: 'action', viewport: 844 } };
  assert.equal(isSevere(grave), true);
  assert.equal(isSevere(pocoCortado), false, 'le falta menos de un tercio: se lee');
  assert.equal(isSevere(boton), true);
  assert.equal(isSevere({ ...boton, detail: { ...boton.detail, what: 'headline' } }), false, 'el titular bajo el pliegue se ve al bajar');
  const reps = findingsToRepairs([leve, grave, pocoCortado, boton], oidMap, oidLines);
  assert.deepEqual(reps.map((r) => r.file + ':' + r.line), ['src/components/sections/Hero.tsx:14', 'src/components/sections/Hero.tsx:22']);
  const manifest = { pieces: { 'escena/ScrollScenes': { status: 'installed', version: '1.1.0' }, 'escena/DeviceFrame': { status: 'customized' } } };
  assert.equal(kitMetricKey(grave, manifest), 'kit-escena-scrollscenes-1.1.0');
  assert.equal(kitMetricKey(boton, manifest), 'kit-escena-deviceframe-custom');
  assert.equal(kitMetricKey({ ...grave, kit: 'firma/GiantHeadline' }, manifest), 'kit-firma-giantheadline-unknown');
  assert.equal(kitMetricKey({ ...grave, kit: null }, manifest), null);
});

test('"mejoró" = ningún grupo (tipo, pantalla, archivo) sube y al menos un hallazgo menos', () => {
  const at = (f) => ({ path: f.file });
  const f = (kind, vp, file) => ({ kind, vp, file, owner: null });
  const antes = [f('overflow-x', 'mobile', 'A.tsx'), f('overflow-x', 'mobile', 'A.tsx'), f('text-clipped', 'laptop', 'B.tsx')];
  // Arregla dos desbordes pero mete un texto encimado: NO es mejora.
  const mezcla = compareMeasurements(antes, [f('text-clipped', 'laptop', 'B.tsx'), f('text-overlap', 'mobile', 'A.tsx')], at, at);
  assert.equal(mezcla.improved, false);
  assert.deepEqual(mezcla.worse, ['text-overlap|mobile|A.tsx 0→1']);
  assert.equal(compareMeasurements(antes, [f('text-clipped', 'laptop', 'B.tsx')], at, at).improved, true);
  assert.equal(compareMeasurements(antes, antes, at, at).improved, false, 'igual no es mejora');
  // El contraste no se repara, pero tampoco puede empeorar.
  assert.equal(compareMeasurements(antes, [f('contrast', 'laptop', 'A.tsx')], at, at).improved, false);
});

test('diferida: sólo si el código (src/) sigue igual; la marca dice "pendiente"', () => {
  const snap = new Map([['src/App.tsx', 'a'], ['src/x.ts', 'b']]);
  assert.equal(sameCode(snap, new Map([['src/App.tsx', 'a'], ['src/x.ts', 'b'], ['supabase/migrations/1.sql', 'z']])), true, 'migraciones renombradas no cuentan');
  assert.equal(sameCode(snap, new Map([['src/App.tsx', 'a'], ['src/x.ts', 'CAMBIÓ']])), false);
  assert.equal(sameCode(snap, new Map([['src/App.tsx', 'a']])), false);
  assert.equal(sameCode(snap, new Map([...snap, ['src/nuevo.tsx', 'n']])), false);
  assert.equal(visualTelemetry({ deferred: true, found: {}, remaining: {} }), ' [VISUAL:pendiente]');
});

test('métrica: forge_lint_runs acepta la fila visual con las piezas de kit y su versión', () => {
  const r = buildLintRun('p1', { direction: 'dark-cinematic@1', lane: 'visual', found: { 'text-clipped': 1, 'kit-escena-scrollscenes-1.1.0': 1 }, autoFixed: 0, repaired: 1, remaining: {} });
  assert.equal(r.error, undefined);
  assert.equal(r.row.lane, 'visual');
  assert.equal(buildLintRun('p1', { direction: 'none@0', lane: 'otra', found: {}, autoFixed: 0, repaired: 0, remaining: {} }).error, 'bad_direction_or_lane');
  assert.equal(buildLintRun('p1', { direction: 'none@0', lane: 'visual', found: { 'MAL DATO': 1 }, autoFixed: 0, repaired: 0, remaining: {} }).error, 'bad_counts');
});

// Raw Paw dcbe7f7d (2026-10-16): F1 (JSX en .ts), F3 (date-fns local) y F4 (clasificador cortado).
import { hasJsx, renameJsxTsFiles } from '../src/utils/jsxInTs.js';
import { parseClassifierJson } from '../src/utils/classifierJson.js';

test('F1: JSX en un .ts nuevo → .tsx; tipos genéricos no son JSX; respaldo sólo con error de JSX', () => {
  assert.equal(hasJsx('return <Ctx.Provider value={v}>{children}</Ctx.Provider>;'), true);
  assert.equal(hasJsx('const a = useState<Cart>(null); const m = new Map<string, Item>();'), false);
  assert.equal(hasJsx('// <Foo /> sólo en un comentario\nexport const x = 1;'), false);
  const orig = new Map([['src/main.tsx', 'x']]);
  const r = renameJsxTsFiles(new Map([['src/lib/cart.ts', 'export const C = () => <div />;'], ['src/lib/utils.ts', 'export const a = 1;']]), orig);
  assert.deepEqual(r.renamed, [['src/lib/cart.ts', 'src/lib/cart.tsx']]);
  assert.ok(r.files.has('src/lib/utils.ts'));
  const back = renameJsxTsFiles(new Map([['src/lib/cart.ts', 'const p = <Ctx.Provider value']]), orig, { errorFile: 'src/lib/cart.ts', errorMessage: 'Expected ">" but found "value"' });
  assert.deepEqual(back.renamed, [['src/lib/cart.ts', 'src/lib/cart.tsx']]);
  assert.equal(renameJsxTsFiles(new Map([['src/lib/cart.ts', 'const p = <Ctx.Provider value']]), orig, { errorFile: 'src/lib/cart.ts', errorMessage: 'Cannot find module' }).renamed.length, 0);
  assert.equal(renameJsxTsFiles(new Map([['src/types.d.ts', 'declare const x: <T>() => T;']]), orig).renamed.length, 0);
});

test('F3: date-fns (y sus subrutas) se compila desde el paquete instalado, sin CDN', async () => {
  const r = await compileFiles({
    'src/main.tsx': "import { format } from 'date-fns';\nimport { es } from 'date-fns/locale';\nimport { addDays } from 'date-fns/addDays';\ndocument.title = format(addDays(new Date(0), 1), 'PPPP', { locale: es });\n",
  });
  assert.equal(r.error, undefined);
  assert.doesNotMatch(r.html, /esm\.sh/);
  assert.match(r.html, /node_modules\/date-fns\/format\.js/);
});

test('F4: respuesta del clasificador cortada → se rescatan los campos completos', () => {
  const cut = '```json\n{\n  "type": "new_feature",\n  "risk": "high",\n  "requiredPatternIds": ["nebu-public-form-safe"],\n  "needs_server": true,\n  "affected_files": [\n    "src/App.tsx",\n    "src/pag';
  const r = parseClassifierJson(cut);
  assert.equal(r.type, 'new_feature');
  assert.equal(r.risk, 'high');
  assert.deepEqual(r.requiredPatternIds, ['nebu-public-form-safe']);
  assert.equal(r.needs_server, true);
  assert.equal(r.affected_files, undefined, 'la lista cortada no se inventa');
  assert.equal(r.salvaged, true);
  assert.deepEqual(parseClassifierJson('```json\n{"type":"fix_bug","risk":"low"}\n```'), { type: 'fix_bug', risk: 'low' });
  assert.deepEqual(parseClassifierJson('nada'), {});
});
