// B-4: POST /api/deploy/:id/rollback (volver a la publicación anterior). Solo la ruta; el intercambio de manifiestos se prueba en sitesCf.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { fakeDb } from './fakeDb.js';
import { registerDeploy } from './routes/deploy.js';

async function start({ projects, rollback }) {
  const calls = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  registerDeploy(app, {
    appUrl: () => '', refreshPendingDomains: async (_id, r) => r, siteUrlFor: async () => null, supabaseStaticDbRepo: () => null, syncAuthSiteUrl: () => {},
    sitePreviewStore: { listSiteFiles: async () => [], makeSource: () => ({}) },
    supabaseAdmin: fakeDb({ forge_projects: projects }),
    cfSites: () => ({ rollback: async (a) => { calls.push(a.projectId); if (rollback) await rollback(); } }),
    requireProjectOwnership: async (req, res, id) => { if (projects.find((p) => p.id === id)?.user_id !== req.userId) { res.status(404).json({ error: 'nf' }); return false; } return true; },
  });
  const server = http.createServer(app).listen(0);
  const post = (id, headers = {}) => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method: 'POST', path: `/api/deploy/${id}/rollback`, headers }, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d) })); });
    rq.on('error', reject); rq.end();
  });
  return { calls, post, close: () => server.close() };
}

test('B-4 rollback: el dueño de un sitio publicado vuelve a la anterior; sin publicar, sin anterior u otra persona = no toca nada', async (t) => {
  const projects = [{ id: 'p1', user_id: 'u1', kind: 'static', deployment_url: 'https://uno.com' }, { id: 'p2', user_id: 'u1', kind: 'static', deployment_url: null }];
  const w = await start({ projects });
  t.after(w.close);
  assert.deepEqual((await w.post('p1')).body, { ok: true, url: 'https://uno.com' });
  assert.equal((await w.post('p2')).body.code, 'NOT_PUBLISHED');
  assert.equal((await w.post('p1', { 'x-user': 'otro' })).status, 404);
  assert.deepEqual(w.calls, ['p1']);
  const none = await start({ projects, rollback: async () => { throw Object.assign(new Error('x'), { code: 'NO_PREVIOUS' }); } });
  t.after(none.close);
  const r = await none.post('p1');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'NO_PREVIOUS');
});
