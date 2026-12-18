import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapLimit } from './mapLimit.js';

test('mapLimit: respeta el tope y conserva el orden', async () => {
  let active = 0, peak = 0;
  const out = await mapLimit([30, 10, 20, 5, 15], 2, async (ms, i) => {
    active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, ms));
    active--;
    return i;
  });
  assert.deepEqual(out, [0, 1, 2, 3, 4]);
  assert.equal(peak, 2);
});

test('mapLimit: lista vacía y error que se propaga', async () => {
  assert.deepEqual(await mapLimit([], 8, async () => 1), []);
  await assert.rejects(mapLimit([1, 2], 8, async (x) => { if (x === 2) throw new Error('falla'); }), /falla/);
});
