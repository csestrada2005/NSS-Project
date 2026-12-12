import test from 'node:test';
import assert from 'node:assert/strict';
import { chunks, selectAll } from './selectAll.js';

// Imita la API de Supabase: nunca devuelve más de `cap` filas por lectura, aunque el rango pida más.
const capped = (rows, cap = 1000) => () => {
  const q = { order: () => q, range: (a, b) => Promise.resolve({ data: rows.slice(a, Math.min(b + 1, a + cap)), error: null }) };
  return q;
};

test('selectAll trae las 2,500 filas aunque la API corte en 1,000', async () => {
  const rows = Array.from({ length: 2500 }, (_, i) => ({ path: `f${i}` }));
  const r = await selectAll(capped(rows));
  assert.equal(r.data.length, 2500);
  assert.equal(r.data.at(-1).path, 'f2499');
});

test('selectAll: exactamente 1,000 filas pide una página más y para', async () => {
  const r = await selectAll(capped(Array.from({ length: 1000 }, (_, i) => ({ path: `f${i}` }))));
  assert.equal(r.data.length, 1000);
});

test('selectAll devuelve el error de la consulta', async () => {
  const q = { order: () => q, range: () => Promise.resolve({ data: null, error: { message: 'x' } }) };
  assert.deepEqual(await selectAll(() => q), { data: null, error: { message: 'x' } });
});

test('chunks parte en grupos de 100', () => {
  assert.deepEqual(chunks([...Array(250).keys()]).map((c) => c.length), [100, 100, 50]);
  assert.deepEqual(chunks([]), []);
});
