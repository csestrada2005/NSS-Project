import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../scripts/listRoutes.mjs';

const ref = ['GET /a', 'USE requireAuth /api', 'POST /api/x/:id', 'POST /api/x/special', 'GET /api/y', 'GET /api/z'];

test('B5 compare: idéntica, y mover rutas que no se solapan sigue siendo equivalente', () => {
  assert.deepEqual(compare(ref, [...ref]).identical, true);
  const moved = ['GET /a', 'USE requireAuth /api', 'GET /api/z', 'POST /api/x/:id', 'POST /api/x/special', 'GET /api/y'];
  const r = compare(ref, moved);
  assert.equal(r.identical, false);
  assert.equal(r.equivalent, true);
});

test('B5 compare: invertir dos rutas que SE solapan, cruzar un middleware, perder o inventar una ruta, se detecta', () => {
  const swapped = ['GET /a', 'USE requireAuth /api', 'POST /api/x/special', 'POST /api/x/:id', 'GET /api/y', 'GET /api/z'];
  assert.match(compare(ref, swapped).problems.join(), /orden relativo invertido/);
  const crossed = ['GET /a', 'GET /api/y', 'USE requireAuth /api', 'POST /api/x/:id', 'POST /api/x/special', 'GET /api/z'];
  assert.match(compare(ref, crossed).problems.join(), /cambió de lado/);
  assert.equal(compare(ref, ref.slice(1)).equivalent, false);
  assert.equal(compare(ref, [...ref, 'GET /nueva']).equivalent, false);
});
