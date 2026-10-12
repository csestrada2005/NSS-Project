import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OVERVIEW_SQL, readProjectOverview } from './dbOverview.js';

// 2026-10-12: el Resumen lee la base DEL PROYECTO, nunca la principal.

const clock = () => { let t = 1000; return () => (t += 42); };

test('base que responde: tablas, personas registradas y latencia', async () => {
  let seen = '';
  const ov = await readProjectOverview(async (sql) => { seen = sql; return { data: [{ tables: 7, users: 2 }], error: null }; }, clock());
  assert.equal(seen, OVERVIEW_SQL);
  assert.deepEqual(ov, { provisioned: true, connected: true, latencyMs: 42, tables: 7, users: 2 });
});

test('la consulta cuenta tablas de public y usuarios del login del sitio', () => {
  assert.match(OVERVIEW_SQL, /table_schema = 'public'/);
  assert.match(OVERVIEW_SQL, /table_type = 'BASE TABLE'/);
  assert.match(OVERVIEW_SQL, /from auth\.users/);
  assert.doesNotMatch(OVERVIEW_SQL, /profiles/);
});

test('error, respuesta vacía o excepción → no conectada, sin números', async () => {
  const off = { provisioned: true, connected: false, latencyMs: null, tables: null, users: null };
  assert.deepEqual(await readProjectOverview(async () => ({ data: null, error: { message: 'x' } })), off);
  assert.deepEqual(await readProjectOverview(async () => ({ data: [], error: null })), off);
  assert.deepEqual(await readProjectOverview(async () => { throw new Error('red'); }), off);
});

test('valores raros no se muestran como números', async () => {
  const ov = await readProjectOverview(async () => ({ data: [{ tables: '7', users: -1 }], error: null }));
  assert.equal(ov.tables, null);
  assert.equal(ov.users, null);
});
