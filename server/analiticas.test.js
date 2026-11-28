import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { fakeDb } from './fakeDb.js';
import { registerAnaliticas } from './routes/analiticas.js';
import { psiScores, summarizeVisits, visitRange } from './siteVisits.js';

// B7b (2026-11-27): pestaña Analíticas. Lo que importa: quién ve (dueño o equipo, no un cliente), que las cifras salgan bien sumadas,
// y que Lighthouse audite SOLO la dirección publicada que dice la base.
const P = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-2222-3333-4444-555555555555';
const v = (day, path, source, device, views, visits) => ({ project_id: P, day, path, source, device, views, visits });

function world({ psi = { status: 200, body: { lighthouseResult: { categories: { performance: { score: 0.87 }, accessibility: { score: 1 }, 'best-practices': { score: 0.5 }, seo: { score: 0.9 } }, audits: { 'largest-contentful-paint': { numericValue: 2100.4 }, 'cumulative-layout-shift': { numericValue: 0.012345 } } } } }, deployed = 'nebu-x.vercel.app', logs = [] } = {}) {
  const db = fakeDb({
    forge_projects: [{ id: P, user_id: 'owner', kind: 'static', deployment_url: deployed, count_visits: true }],
    profiles: [{ id: 'dev1', role: 'dev' }, { id: 'cli', role: 'cliente' }, { id: 'owner', role: 'cliente' }],
    forge_site_visits: [v('2026-11-27', '/', 'direct', 'desktop', 5, 3), v('2026-11-27', '/menu.html', 'internal', 'desktop', 2, 0), v('2026-11-28', '/', 'search', 'mobile', 1, 1), { ...v('2026-11-28', '/', 'direct', 'desktop', 9, 9), project_id: OTHER }],
    forge_analytics: [],
  });
  const psiCalls = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  registerAnaliticas(app, { supabaseAdmin: db, logSitio: (...a) => logs.push(a.join(' ')), pageSpeedKey: () => 'K', fetchImpl: async (url) => { psiCalls.push(url); return { status: psi.status, ok: psi.status === 200, json: async () => psi.body }; } });
  const server = http.createServer(app).listen(0);
  const call = (method, path, user, body) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path, headers: { 'x-user': user, 'content-type': 'application/json' } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, j: b ? JSON.parse(b) : null }));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  return { db, call, psiCalls, close: () => server.close() };
}

test('visitas: el dueño y el equipo ven las cifras sumadas; un cliente ajeno no; otro proyecto no se mezcla', async () => {
  const w = world();
  try {
    const r = await w.call('GET', `/api/projects/${P}/visits?from=2026-11-26&to=2026-11-28`, 'owner');
    assert.equal(r.s, 200);
    assert.equal(r.j.since, '2026-11-27');
    assert.deepEqual(r.j.totals, { visits: 4, views: 8 });
    assert.deepEqual(r.j.days.map((d) => [d.day, d.visits, d.views]), [['2026-11-26', 0, 0], ['2026-11-27', 3, 7], ['2026-11-28', 1, 1]]);
    assert.deepEqual(r.j.pages, [{ path: '/', visits: 4, views: 6 }, { path: '/menu.html', visits: 0, views: 2 }]);
    assert.deepEqual(r.j.sources, { direct: 3, search: 1, social: 0, other: 0 });
    assert.deepEqual(r.j.devices, { mobile: 1, desktop: 3 });
    assert.equal(r.j.countOn, true);
    assert.equal(r.j.published, true);
    assert.equal((await w.call('GET', `/api/projects/${P}/visits?from=2026-11-26&to=2026-11-28`, 'dev1')).s, 200);
    assert.equal((await w.call('GET', `/api/projects/${P}/visits`, 'cli')).s, 403);
    assert.equal((await w.call('GET', `/api/projects/${OTHER}/visits`, 'owner')).s, 404);
    assert.equal((await w.call('GET', `/api/projects/${P}/visits?from=2026-12-01&to=2026-11-01`, 'owner')).s, 400);
  } finally { w.close(); }
});

test('Lighthouse: audita la dirección de la base (no una que mande el navegador), guarda y devuelve lo último', async () => {
  const w = world();
  try {
    const r = await w.call('POST', `/api/projects/${P}/lighthouse`, 'dev1', { strategy: 'desktop', url: 'https://evil.test' });
    assert.equal(r.s, 200);
    assert.equal(w.psiCalls.length, 1);
    assert.ok(w.psiCalls[0].includes(`url=${encodeURIComponent('https://nebu-x.vercel.app')}`) && w.psiCalls[0].includes('strategy=desktop') && w.psiCalls[0].includes('key=K'));
    assert.equal(w.psiCalls[0].includes('evil'), false);
    assert.equal(r.j.perf_score, 87);
    const last = await w.call('GET', `/api/projects/${P}/lighthouse`, 'owner');
    assert.equal(last.j.url, 'https://nebu-x.vercel.app');
    assert.equal(last.j.last.perf_score, 87);
    assert.equal((await w.call('POST', `/api/projects/${P}/lighthouse`, 'cli')).s, 403);
  } finally { w.close(); }
});

test('Lighthouse: sin publicar → 409; cuota de Google → 503 QUOTA; 11.º en una hora → 429', async () => {
  const unpublished = world({ deployed: null });
  try { assert.equal((await unpublished.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).j.code, 'NOT_PUBLISHED'); } finally { unpublished.close(); }
  const logs = [];
  const bad = world({ psi: { status: 400, body: { error: { message: 'Lighthouse returned error: NO_FCP key=K' } } }, logs });
  try {
    assert.equal((await bad.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).j.code, 'PSI_ERROR');
    assert.match(logs.join('\n'), /PageSpeed 400 .*NO_FCP key=\*\*\*/);   // la explicación de Google llega al registro, sin la llave
  } finally { bad.close(); }
  const quota = world({ psi: { status: 429, body: {} } });
  try { assert.equal((await quota.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).j.code, 'QUOTA'); } finally { quota.close(); }
  const many = world();
  try {
    for (let i = 0; i < 10; i++) assert.equal((await many.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).s, 200);
    assert.equal((await many.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).s, 429);
  } finally { many.close(); }
});

test('visitRange y psiScores: 30 días por defecto, tope de 366; calificaciones faltantes quedan vacías', () => {
  assert.deepEqual(visitRange({}, '2026-11-30'), { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(visitRange({ from: '2025-01-01', to: '2026-11-30' }), null);
  assert.equal(visitRange({ from: 'ayer', to: '2026-11-30' }), null);
  assert.deepEqual(psiScores({}), { perf_score: null, a11y_score: null, best_practices_score: null, seo_score: null, lcp_ms: null, tbt_ms: null, cls: null, ttfb_ms: null });
  assert.equal(summarizeVisits([], { from: '2026-11-30', to: '2026-11-30' }).days.length, 1);
});
