import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPendingVisual, describeOutcome } from './pendingVisualReview.js';

// 2026-10-18 (Samuel): las reparaciones visuales ya pagadas no se tiran.
// (1) en espera con el proyecto, (2) juicio archivo por archivo.

const f = (kind, vp, owner) => ({ kind, vp, owner });
const loc = (x) => (x.owner ? { path: x.owner } : null);
const A = 'src/components/sections/HeroSection.tsx';
const B = 'src/components/sections/ProductsSection.tsx';
const C = 'src/components/layout/Footer.tsx';

test('server.js: guardar, leer, toma atómica condicionada al id y desenlace', () => {
  const server = readFileSync(new URL('./routes/proyectoSeguridad.js', import.meta.url), 'utf8');
  for (const route of ["app.get('/api/projects/:projectId/pending-visual-review'", "app.put('/api/projects/:projectId/pending-visual-review'",
    "app.post('/api/projects/:projectId/pending-visual-review/take'", "app.post('/api/projects/:projectId/pending-visual-review/outcome'"]) {
    assert.ok(server.includes(route), route);
  }
  assert.match(server, /\.eq\('pending_visual_review->>id', id\)/);
});
