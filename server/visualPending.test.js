import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { judgeRepairsByFile, codeHash, sameCode } from '../src/utils/visualMeasure.js';
import { buildPendingVisual, describeOutcome } from './pendingVisualReview.js';

// 2026-10-18 (Samuel): las reparaciones visuales ya pagadas no se tiran.
// (1) en espera con el proyecto, (2) juicio archivo por archivo.

const f = (kind, vp, owner) => ({ kind, vp, owner });
const loc = (x) => (x.owner ? { path: x.owner } : null);
const A = 'src/components/sections/HeroSection.tsx';
const B = 'src/components/sections/ProductsSection.tsx';
const C = 'src/components/layout/Footer.tsx';

test('todas mejoran → se quedan todas', () => {
  const before = [f('text-overlap', 'laptop', A), f('text-overlap', 'mobile', B)];
  const v = judgeRepairsByFile(before, [], loc, loc, [A, B]);
  assert.deepEqual(v, { keep: [A, B], revert: [], reason: 'reparado 2/2', measureAgain: false });
});

test('una empeora → se descarta SÓLO esa; la combinación se mide una vez más', () => {
  const before = [f('text-overlap', 'laptop', A), f('text-overlap', 'mobile', B), f('clipped', 'laptop', C)];
  const after = [f('clipped', 'laptop', C), f('clipped', 'laptop', C)];
  const v = judgeRepairsByFile(before, after, loc, loc, [A, B, C]);
  assert.deepEqual(v.keep, [A, B]);
  assert.deepEqual(v.revert, [C]);
  assert.equal(v.measureAgain, true);
  assert.match(v.reason, /clipped\|laptop\|src\/components\/layout\/Footer\.tsx 1→2/);
});

test('empeora algo en un archivo que nadie reparó → no se puede atribuir: no se queda nada', () => {
  const before = [f('text-overlap', 'laptop', A)];
  const after = [f('overflow', 'mobile', C)];
  const v = judgeRepairsByFile(before, after, loc, loc, [A]);
  assert.deepEqual(v.keep, []);
  assert.match(v.reason, /fuera de lo reparado/);
});

test('ni mejora ni empeora → nada (como antes)', () => {
  const before = [f('text-overlap', 'laptop', A)];
  const v = judgeRepairsByFile(before, before, loc, loc, [A]);
  assert.deepEqual(v.keep, []);
  assert.match(v.reason, /no mejoró \(1 → 1\)/);
});

test('huella del código: cambia con el código, no con site.json ni fuera de src/', () => {
  const files = new Map([[A, 'a'], [B, 'b'], ['src/data/site.json', '{}'], ['package.json', '{}']]);
  const h = codeHash(files);
  assert.equal(codeHash(new Map(files).set('src/data/site.json', '{"phone":"1"}')), h);
  assert.equal(codeHash(new Map(files).set('package.json', '{"x":1}')), h);
  assert.notEqual(codeHash(new Map(files).set(A, 'a2')), h);
  assert.notEqual(codeHash(new Map(files).set('src/new.ts', 'x')), h);
  assert.equal(sameCode(files, new Map(files).set('src/data/site.json', 'otro')), true);
});

test('lo que se guarda con el proyecto: validado, sin código entero, y el desenlace a Render', () => {
  const ok = buildPendingVisual({ id: 'p1', kind: 'repair', codeHash: '3:abc', candidate: { [A]: 'nuevo', 'package.json': 'x' }, intent: { id: 'i1' } });
  assert.deepEqual(Object.keys(ok.pending.candidate), [A]); // sólo src/
  assert.equal(ok.pending.intent.id, 'i1');
  assert.equal(buildPendingVisual({ id: 'p1', kind: 'repair', codeHash: 'h' }).error, 'candidate_required');
  assert.equal(buildPendingVisual({ id: 'p1', kind: 'otra', codeHash: 'h' }).error, 'invalid');
  assert.equal(buildPendingVisual({ id: 'p2', kind: 'review', codeHash: 'h' }).pending.kind, 'review');
  assert.equal(describeOutcome('x', 'repair', 'code-changed'), '[visual-pending] x · repair · code-changed');
});

test('server.js: guardar, leer, toma atómica condicionada al id y desenlace', () => {
  const server = readFileSync(new URL('./routes/proyectoSeguridad.js', import.meta.url), 'utf8');
  for (const route of ["app.get('/api/projects/:projectId/pending-visual-review'", "app.put('/api/projects/:projectId/pending-visual-review'",
    "app.post('/api/projects/:projectId/pending-visual-review/take'", "app.post('/api/projects/:projectId/pending-visual-review/outcome'"]) {
    assert.ok(server.includes(route), route);
  }
  assert.match(server, /\.eq\('pending_visual_review->>id', id\)/);
});

test('tope: intentos y fecha de ORIGEN se conservan entre guardados; desenlaces still-pending y expired', () => {
  const first = buildPendingVisual({ id: 'p', kind: 'review', codeHash: 'h' }).pending;
  assert.equal(first.attempts, 0);
  const again = buildPendingVisual({ id: 'p', kind: 'review', codeHash: 'h', attempts: 2, createdAt: '2026-10-11T10:00:00.000Z' }).pending;
  assert.equal(again.attempts, 2);
  assert.equal(again.createdAt, '2026-10-11T10:00:00.000Z');
  // Una fecha futura o basura no cuela: se usa la de ahora.
  assert.notEqual(buildPendingVisual({ id: 'p', kind: 'review', codeHash: 'h', createdAt: '2999-01-01T00:00:00Z' }).pending.createdAt, '2999-01-01T00:00:00.000Z');
  assert.equal(describeOutcome('x', 'repair', 'still-pending', 'pestaña oculta a los 12 s (intento 1 de 3)'),
    '[visual-pending] x · repair · still-pending · pestaña oculta a los 12 s (intento 1 de 3)');
  const orch = readFileSync(new URL('../src/services/AIOrchestrator.ts', import.meta.url), 'utf8');
  assert.match(orch, /attempts >= MAX_PENDING_ATTEMPTS \|\| ageMs > MAX_PENDING_AGE_MS/);
  assert.match(orch, /outcome\('expired', why\)/);
  const vr = readFileSync(new URL('../src/services/VisualReview.ts', import.meta.url), 'utf8');
  assert.match(vr, /MAX_PENDING_ATTEMPTS = 3;/);
  assert.match(vr, /MAX_PENDING_AGE_MS = 7 \* 24 \* 60 \* 60 \* 1000;/);
});
