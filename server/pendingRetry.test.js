import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFailedRetry, claimRetry, claimPending, waitingOnly,
  RETRY_STATUS, RETRYING_STATUS, PENDING_STATUS, RETRY_STALE_MS,
} from './pendingGeneration.js';

// Fila en memoria con UPDATE condicionado (lo que hace Postgres con la fila bloqueada).
function row(initial) {
  let value = initial;
  return {
    get: () => value,
    read: async () => ({ available: true, pending: value }),
    updateIf: async (next, expected) => {
      await new Promise((r) => setImmediate(r)); // las dos tomas leen antes de escribir
      if (value?.status !== expected.status) return 0;
      if (expected.claimedAt && value.claimedAt !== expected.claimedAt) return 0;
      value = next;
      return 1;
    },
  };
}

const failed = () => buildFailedRetry({ prompt: 'Sitio para mi panadería', stage: 'build', reason: 'ARCHITECT_UNAVAILABLE' }).retry;

test('G-1: dos tomas a la vez del reintento → una ok, la otra taken', async () => {
  const r = row(failed());
  const [a, b] = await Promise.all([claimRetry(r), claimRetry(r)]);
  assert.deepEqual([a.status, b.status].sort(), ['ok', 'taken']);
  assert.equal(r.get().status, RETRYING_STATUS);
});

test('un reintento en curso no se vuelve a tomar; uno abandonado (> 30 min) sí', async () => {
  const t0 = Date.parse('2026-10-16T10:00:00Z');
  const r = row({ ...failed(), status: RETRYING_STATUS, claimedAt: new Date(t0).toISOString() });
  assert.equal((await claimRetry({ ...r, now: () => t0 + 60_000 })).status, 'taken');
  assert.equal((await claimRetry({ ...r, now: () => t0 + RETRY_STALE_MS + 1 })).status, 'ok');
});

test('G-3: el estado de reintento no reactiva la espera de elección', async () => {
  const pending = failed();
  assert.equal(pending.status, RETRY_STATUS);
  assert.equal(waitingOnly(pending), null);
  const r = row(pending);
  assert.equal((await claimPending({ read: r.read, updateIfWaiting: async () => 1 })).status, 'taken');
  assert.equal(waitingOnly({ status: PENDING_STATUS }).status, PENDING_STATUS);
});

test('buildFailedRetry valida pedido y etapa', () => {
  assert.equal(buildFailedRetry({ stage: 'build' }).error, 'prompt_required');
  assert.equal(buildFailedRetry({ prompt: 'x', stage: 'otra' }).error, 'stage_required');
  assert.equal(buildFailedRetry({ prompt: 'x', stage: 'brief' }).retry.stage, 'brief');
});
