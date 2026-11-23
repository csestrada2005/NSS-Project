import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAiHealth } from './aiHealth.js';

function fakeClock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('10 comprobaciones simultáneas → 1 sola llamada a la IA', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const health = createAiHealth({ probe: async () => { calls++; await gate; return { ok: true, status: 200 }; } });
  const all = Promise.all(Array.from({ length: 10 }, () => health.check()));
  release();
  const results = await all;
  assert.equal(calls, 1);
  assert.ok(results.every((r) => r.ok === true));
});

test('3 s después usa lo guardado; 6 s después vuelve a preguntar', async () => {
  let calls = 0;
  const clock = fakeClock();
  const health = createAiHealth({ probe: async () => { calls++; return { ok: true, status: 200 }; }, now: clock.now });
  await health.check();
  clock.advance(3000);
  const second = await health.check();
  assert.equal(calls, 1);
  assert.equal(second.cached, true);
  clock.advance(3000);
  await health.check();
  assert.equal(calls, 2);
});

test('la IA en 529 → ok:false con su status; un fallo de red → status 0', async () => {
  const down = createAiHealth({ probe: async () => ({ ok: false, status: 529 }) });
  assert.deepEqual(await down.check(), { ok: false, status: 529, cached: false });
  const net = createAiHealth({ probe: async () => { throw new TypeError('fetch failed'); } });
  assert.deepEqual(await net.check(), { ok: false, status: 0, cached: false });
});

test('/api/health/ai exige sesión: se registra después de requireAuth', () => {
  const src = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const auth = src.indexOf('app.use("/api/", requireAuth);');
  const call = src.indexOf('registerUtilidades(app,');   // B5.5: la ruta vive en server/routes/utilidades.js
  const routes = readFileSync(new URL('./routes/utilidades.js', import.meta.url), 'utf8');
  assert.ok(auth > 0 && call > auth && routes.includes("app.get('/api/health/ai'"));
});
