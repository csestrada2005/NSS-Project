import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteProjectWithDatabase, refFromSupabaseUrl } from './projectDelete.js';

// Borrar un proyecto borra también su base (2026-10-12): primero la base,
// después la fila; si la base falla, la fila se queda.

function harness({ status = 200, throws = false, rowError = null } = {}) {
  const calls = [];
  let rowDeleted = false;
  return {
    calls,
    get rowDeleted() { return rowDeleted; },
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method });
      if (throws) throw new Error('network');
      return { ok: status >= 200 && status < 300, status };
    },
    deleteRow: async () => { rowDeleted = !rowError; return { error: rowError }; },
  };
}

test('con base: borra la base en Supabase y después la fila', async () => {
  const h = harness();
  const r = await deleteProjectWithDatabase({ ref: 'abc123', mainRef: 'main999', token: 't', fetchImpl: h.fetchImpl, deleteRow: h.deleteRow });
  assert.deepEqual(r, { status: 200, body: { deleted: true, databaseDeleted: true } });
  assert.deepEqual(h.calls, [{ url: 'https://api.supabase.com/v1/projects/abc123', method: 'DELETE' }]);
  assert.equal(h.rowDeleted, true);
});

test('sin base: sólo la fila, sin llamar a Supabase', async () => {
  const h = harness();
  const r = await deleteProjectWithDatabase({ ref: null, mainRef: 'main999', token: 't', fetchImpl: h.fetchImpl, deleteRow: h.deleteRow });
  assert.equal(r.status, 200);
  assert.equal(r.body.databaseDeleted, false);
  assert.equal(h.calls.length, 0);
});

test('Supabase falla: la fila NO se borra (nada de bases huérfanas cobrando)', async () => {
  for (const opts of [{ status: 500 }, { status: 401 }, { throws: true }]) {
    const h = harness(opts);
    const r = await deleteProjectWithDatabase({ ref: 'abc123', mainRef: null, token: 't', fetchImpl: h.fetchImpl, deleteRow: h.deleteRow });
    assert.equal(r.status, 502);
    assert.equal(h.rowDeleted, false);
  }
});

test('la base ya no existía (404): se borra la fila igual', async () => {
  const h = harness({ status: 404 });
  const r = await deleteProjectWithDatabase({ ref: 'abc123', mainRef: null, token: 't', fetchImpl: h.fetchImpl, deleteRow: h.deleteRow });
  assert.equal(r.status, 200);
  assert.equal(h.rowDeleted, true);
});

test('jamás borra la base principal de Wyrd', async () => {
  const h = harness();
  const r = await deleteProjectWithDatabase({ ref: 'MAIN999', mainRef: 'main999', token: 't', fetchImpl: h.fetchImpl, deleteRow: h.deleteRow });
  assert.equal(r.status, 409);
  assert.equal(h.calls.length, 0);
  assert.equal(h.rowDeleted, false);
});

test('sin token de gestión: no borra nada', async () => {
  const h = harness();
  const r = await deleteProjectWithDatabase({ ref: 'abc123', mainRef: null, token: undefined, fetchImpl: h.fetchImpl, deleteRow: h.deleteRow });
  assert.equal(r.status, 503);
  assert.equal(h.rowDeleted, false);
});

test('refFromSupabaseUrl', () => {
  assert.equal(refFromSupabaseUrl('https://ksjpiuajgjujsijbspig.supabase.co'), 'ksjpiuajgjujsijbspig');
  assert.equal(refFromSupabaseUrl('https://x.example.com'), null);
  assert.equal(refFromSupabaseUrl(undefined), null);
});
