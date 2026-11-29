import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restoreVercelAddressFor, retireVercelAddress, retireVercelAddressFor } from './vercelAddress.js';

// V2 (2026-11-11): quitar la dirección *.vercel.app SOLO con un dominio propio ya verificado, sin romper nada si Vercel no la deja quitar.
function vercel(domains, { failDelete = [], listStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, team: u.searchParams.get('teamId'), auth: init.headers?.Authorization });
    if ((init.method ?? 'GET') === 'GET') return { ok: listStatus === 200, status: listStatus, json: async () => ({ domains }) };
    const name = decodeURIComponent(u.pathname.split('/').pop());
    return failDelete.includes(name) ? { ok: false, status: 403 } : { ok: true, status: 200 };
  };
  return { calls, fetchImpl, deletes: () => calls.filter((c) => c.method === 'DELETE').map((c) => decodeURIComponent(c.path.split('/').pop())) };
}
const base = { token: 'T', teamId: 'team_x', projectName: 'nebu-p1' };

test('con un dominio propio verificado quita TODAS las *.vercel.app y solo esas', async () => {
  const w = vercel([{ name: 'nebu-p1.vercel.app', verified: true }, { name: 'nebu-p1-git-main.vercel.app', verified: true }, { name: 'mi-sitio.com', verified: true }, { name: 'www.mi-sitio.com', verified: true }]);
  const r = await retireVercelAddress({ ...base, fetchImpl: w.fetchImpl });
  assert.deepEqual(r.retired.sort(), ['nebu-p1-git-main.vercel.app', 'nebu-p1.vercel.app']);
  assert.deepEqual(w.deletes().sort(), ['nebu-p1-git-main.vercel.app', 'nebu-p1.vercel.app']);
  assert.deepEqual(r.custom.sort(), ['mi-sitio.com', 'www.mi-sitio.com']);
  assert.ok(w.calls.every((c) => c.team === 'team_x' && c.auth === 'Bearer T'));
});

test('sin dominio propio, o con uno SIN verificar, no borra nada (el sitio nunca se queda sin dirección)', async () => {
  for (const domains of [[{ name: 'nebu-p1.vercel.app', verified: true }], [{ name: 'nebu-p1.vercel.app', verified: true }, { name: 'mi-sitio.com', verified: false }], []]) {
    const w = vercel(domains);
    const r = await retireVercelAddress({ ...base, fetchImpl: w.fetchImpl });
    assert.deepEqual([r.retired, w.deletes()], [[], []]);
  }
});

test('si Vercel no deja quitar una, sigue con las demás y lo reporta; si no puede ni leer, lanza', async () => {
  const w = vercel([{ name: 'a.vercel.app', verified: true }, { name: 'b.vercel.app', verified: true }, { name: 'mi-sitio.com', verified: true }], { failDelete: ['a.vercel.app'] });
  const r = await retireVercelAddress({ ...base, fetchImpl: w.fetchImpl });
  assert.deepEqual([r.retired, r.failed], [['b.vercel.app'], [{ name: 'a.vercel.app', status: 403 }]]);
  await assert.rejects(() => retireVercelAddress({ ...base, fetchImpl: vercel([], { listStatus: 500 }).fetchImpl }), /500/);
});

test('el paso completo guarda el dominio como dirección SOLO si se quitó la de Vercel', async () => {
  const saved = [];
  const logs = [];
  const run = (w, siteUrl) => retireVercelAddressFor({ vercel: base, siteUrlFor: async () => siteUrl, saveUrl: async (u) => { saved.push(u); }, fetchImpl: w.fetchImpl, log: (l) => logs.push(l) });

  const ok = await run(vercel([{ name: 'nebu-p1.vercel.app', verified: true }, { name: 'mi-sitio.com', verified: true }]), 'https://mi-sitio.com');
  assert.deepEqual([ok.done, saved], [true, ['https://mi-sitio.com']]);

  saved.length = 0;
  const blocked = await run(vercel([{ name: 'nebu-p1.vercel.app', verified: true }, { name: 'mi-sitio.com', verified: true }], { failDelete: ['nebu-p1.vercel.app'] }), 'https://mi-sitio.com');
  assert.deepEqual([blocked.done, saved], [false, []]);                         // Vercel no la quitó: no se cambia lo guardado
  assert.match(logs.join('\n'), /las dos direcciones conviven/);

  const none = await run(vercel([{ name: 'nebu-p1.vercel.app', verified: true }]), 'https://nebu-p1.vercel.app');
  assert.deepEqual([none.done, saved], [false, []]);

  const wrong = await run(vercel([{ name: 'nebu-p1.vercel.app', verified: true }, { name: 'mi-sitio.com', verified: true }]), 'https://nebu-p1.vercel.app');
  assert.deepEqual([wrong.done, saved], [true, []]);                              // jamás se guarda una dirección .vercel.app como «el dominio»
});

test('nunca lanza: sin Vercel, error de lectura o de guardado salen como {done:false}', async () => {
  assert.deepEqual(await retireVercelAddressFor({ vercel: null, siteUrlFor: async () => null, saveUrl: async () => {} }), { done: false, reason: 'sin Vercel' });
  const err = await retireVercelAddressFor({ vercel: base, siteUrlFor: async () => 'https://x.com', saveUrl: async () => {}, fetchImpl: vercel([], { listStatus: 500 }).fetchImpl, log: () => {} });
  assert.deepEqual(err, { done: false, reason: 'error' });
  const saveFails = await retireVercelAddressFor({
    vercel: base, siteUrlFor: async () => 'https://mi-sitio.com', saveUrl: async () => { throw new Error('db'); },
    fetchImpl: vercel([{ name: 'a.vercel.app', verified: true }, { name: 'mi-sitio.com', verified: true }]).fetchImpl, log: () => {},
  });
  assert.equal(saveFails.done, false);
});

test('W5: quitar el último dominio regresa <proyecto>.vercel.app y la guarda; si Vercel falla no guarda nada ni lanza', async () => {
  const world = (status, code) => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url); calls.push({ method: init.method ?? 'GET', path: u.pathname, body: init.body });
      if ((init.method ?? 'GET') === 'POST') return { ok: status === 200, status, json: async () => (status === 200 ? { verified: true } : { error: { code } }) };
      return { ok: true, status: 200, json: async () => ({ verified: true }) };   // ya estaba en el proyecto
    };
    return { calls, fetchImpl };
  };
  for (const [status, code] of [[200], [409, 'domain_already_in_use']]) {
    const w = world(status, code); const saved = [];
    const r = await restoreVercelAddressFor({ vercel: base, saveUrl: async (u) => { saved.push(u); }, fetchImpl: w.fetchImpl, log: () => {} });
    assert.deepEqual([r.done, saved], [true, ['https://nebu-p1.vercel.app']]);
    assert.equal(JSON.parse(w.calls[0].body).name, 'nebu-p1.vercel.app');
    assert.equal(w.calls[0].path, '/v10/projects/nebu-p1/domains');
  }
  const w = world(403, 'forbidden'); const saved = [];
  const r = await restoreVercelAddressFor({ vercel: base, saveUrl: async (u) => { saved.push(u); }, fetchImpl: w.fetchImpl, log: () => {} });
  assert.deepEqual([r.done, saved], [false, []]);
  assert.deepEqual(await restoreVercelAddressFor({ vercel: null, saveUrl: async () => {}, log: () => {} }), { done: false, reason: 'sin Vercel' });
});
