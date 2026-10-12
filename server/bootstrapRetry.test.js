import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapProjectWithRetry, isTransientBootstrapError } from './bootstrapProject.js';

// Reintentos del contrato SQL (2026-10-12): la clínica 1784bf54 falló con
// "500 … 28P01: password authentication failed" justo después de crearse.

const err = (message, status) => Object.assign(new Error(message), status ? { status } : {});
const PASSWORD = err('bootstrapProject: Management API 500 — Failed to run sql query: FATAL:  28P01: password authentication failed for user "postgres"', 500);

test('qué errores son pasajeros', () => {
  assert.equal(isTransientBootstrapError(PASSWORD), true);
  assert.equal(isTransientBootstrapError(err('x', 503)), true);
  assert.equal(isTransientBootstrapError(err('bootstrapProject: network failure — ECONNRESET')), true);
  assert.equal(isTransientBootstrapError(err('bootstrapProject: Management API 401 — Unauthorized', 401)), false);
  assert.equal(isTransientBootstrapError(err('bootstrapProject: Management API 400 — syntax error', 400)), false);
});

function harness(results) {
  const calls = { bootstrap: 0, sleeps: [] };
  return {
    calls,
    opts: {
      attempts: 6,
      delayMs: 20000,
      sleep: async (ms) => { calls.sleeps.push(ms); },
      log: () => {},
      bootstrap: async () => {
        const r = results[calls.bootstrap++];
        if (r) throw r;
      },
    },
  };
}

test('el caso de la clínica: falla dos veces por contraseña y a la tercera instala', async () => {
  const h = harness([PASSWORD, PASSWORD, null]);
  const r = await bootstrapProjectWithRetry('ref', 't', h.opts);
  assert.deepEqual(r, { attempts: 3 });
  assert.deepEqual(h.calls.sleeps, [20000, 20000]);
});

test('a la primera: sin esperas', async () => {
  const h = harness([null]);
  assert.deepEqual(await bootstrapProjectWithRetry('ref', 't', h.opts), { attempts: 1 });
  assert.equal(h.calls.sleeps.length, 0);
});

test('error que no es pasajero: no reintenta y lo relanza', async () => {
  const bad = err('bootstrapProject: Management API 401 — Unauthorized', 401);
  const h = harness([bad, null]);
  await assert.rejects(bootstrapProjectWithRetry('ref', 't', h.opts), bad);
  assert.equal(h.calls.bootstrap, 1);
});

test('se rinde tras 6 intentos y relanza el último error', async () => {
  const h = harness(Array(6).fill(PASSWORD));
  await assert.rejects(bootstrapProjectWithRetry('ref', 't', h.opts), PASSWORD);
  assert.equal(h.calls.bootstrap, 6);
  assert.equal(h.calls.sleeps.length, 5);
});
