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

const GOOD = { status: 200, body: { lighthouseResult: { categories: { performance: { score: 0.87 }, accessibility: { score: 1 }, 'best-practices': { score: 0.5 }, seo: { score: 0.9 } }, audits: { 'largest-contentful-paint': { numericValue: 2100.4 }, 'cumulative-layout-shift': { numericValue: 0.012345 } } } } };

function world({ psi = () => GOOD, deployed = 'nebu-x.vercel.app', domains = [], lighthouse = [], logs = [], psiTimeoutMs = 240_000 } = {}) {
  const db = fakeDb({
    forge_projects: [{ id: P, user_id: 'owner', kind: 'static', deployment_url: deployed, count_visits: true }],
    profiles: [{ id: 'dev1', role: 'dev' }, { id: 'cli', role: 'cliente' }, { id: 'owner', role: 'cliente' }],
    forge_site_visits: [v('2026-11-27', '/', 'direct', 'desktop', 5, 3), v('2026-11-27', '/menu.html', 'internal', 'desktop', 2, 0), v('2026-11-28', '/', 'search', 'mobile', 1, 1), { ...v('2026-11-28', '/', 'direct', 'desktop', 9, 9), project_id: OTHER }],
    forge_domains: domains.map((d) => ({ project_id: P, created_at: '2026-11-01T00:00:00Z', ...d })),
    forge_lighthouse: lighthouse,
  });
  const psiCalls = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  const fetchImpl = async (url, { signal } = {}) => {
    psiCalls.push(url);
    const r = await psi(new URL(url).searchParams.get('strategy'), signal);
    return { status: r.status, ok: r.status === 200, json: async () => r.body };
  };
  registerAnaliticas(app, { supabaseAdmin: db, logSitio: (...a) => logs.push(a.join(' ')), pageSpeedKey: () => 'K', fetchImpl, psiTimeoutMs });
  const server = http.createServer(app).listen(0);
  const call = (method, path, user, body) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path, headers: { 'x-user': user, 'content-type': 'application/json' } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, j: b ? JSON.parse(b) : null }));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  /** GET /lighthouse hasta que ninguna de las dos siga «midiendo». */
  const settled = async (user = 'owner') => {
    for (let i = 0; i < 200; i++) {
      const r = await call('GET', `/api/projects/${P}/lighthouse`, user);
      if (r.j.mobile?.status !== 'running' && r.j.desktop?.status !== 'running') return r.j;
      await new Promise((ok) => setTimeout(ok, 10));
    }
    throw new Error('sigue midiendo');
  };
  return { db, call, settled, psiCalls, logs, close: () => server.close() };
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

test('Lighthouse: un clic mide celular y computadora en segundo plano, con la dirección de la base (no la del navegador)', async () => {
  const w = world();
  try {
    const r = await w.call('POST', `/api/projects/${P}/lighthouse`, 'dev1', { strategy: 'desktop', url: 'https://evil.test' });
    assert.equal(r.s, 202);
    assert.equal(r.j.status, 'running');
    const j = await w.settled('dev1');
    assert.equal(j.url, 'https://nebu-x.vercel.app');
    assert.equal(j.mobile.status, 'done');
    assert.equal(j.desktop.status, 'done');
    assert.equal(j.mobile.perf_score, 87);
    assert.ok(j.desktop.measured_at);
    assert.deepEqual(w.psiCalls.map((u) => new URL(u).searchParams.get('strategy')).sort(), ['desktop', 'mobile']);
    assert.ok(w.psiCalls.every((u) => u.includes(`url=${encodeURIComponent('https://nebu-x.vercel.app')}`) && u.includes('key=K') && !u.includes('evil')));
    assert.equal((await w.call('POST', `/api/projects/${P}/lighthouse`, 'cli')).s, 403);
    assert.equal((await w.call('GET', `/api/projects/${P}/lighthouse`, 'cli')).s, 403);
  } finally { w.close(); }
});

test('Lighthouse: audita el dominio conectado y activo; uno pendiente no cuenta', async () => {
  const pend = world({ domains: [{ domain: 'pendiente.mx', status: 'pending' }] });
  try { assert.equal((await pend.call('GET', `/api/projects/${P}/lighthouse`, 'owner')).j.url, 'https://nebu-x.vercel.app'); } finally { pend.close(); }
  const act = world({ domains: [{ domain: 'pendiente.mx', status: 'pending' }, { domain: 'mitienda.mx', status: 'active' }] });
  try {
    assert.equal((await act.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).s, 202);
    await act.settled();
    assert.ok(act.psiCalls.every((u) => u.includes(`url=${encodeURIComponent('https://mitienda.mx')}`)));
  } finally { act.close(); }
});

test('Lighthouse: mientras mide no arranca otra; si una falla, la otra sale y las calificaciones de antes se quedan', async () => {
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const logs = [];
  const old = { project_id: P, strategy: 'desktop', status: 'done', perf_score: 40, measured_at: '2026-11-20T00:00:00Z', started_at: '2026-11-20T00:00:00Z' };
  const w = world({ lighthouse: [old], logs, psi: async (s) => { await gate; return s === 'desktop' ? { status: 400, body: { error: { message: 'Lighthouse returned error: NO_FCP key=K' } } } : GOOD; } });
  try {
    assert.equal((await w.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).s, 202);
    const again = await w.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    assert.equal(again.s, 409);
    assert.equal(again.j.code, 'RUNNING');
    release();
    const j = await w.settled();
    assert.equal(j.mobile.status, 'done');
    assert.equal(j.desktop.status, 'failed');
    assert.equal(j.desktop.error_code, 'PSI_ERROR');
    assert.equal(j.desktop.perf_score, 40);   // la medición buena anterior no se borra
    assert.match(logs.join('\n'), /PageSpeed 400 \(desktop\) .*NO_FCP key=\*\*\*/);   // la explicación de Google llega al registro, sin la llave
    assert.equal(w.psiCalls.length, 2);
  } finally { w.close(); }
});

test('Lighthouse: Google tarda de más → TIMEOUT; cuota → QUOTA; sin publicar → 409; Render reiniciado a media medición → falló', async () => {
  const slow = world({ psiTimeoutMs: 30, psi: (_s, signal) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('abort')))) });
  try {
    await slow.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    const j = await slow.settled();
    assert.deepEqual([j.mobile.error_code, j.desktop.error_code], ['TIMEOUT', 'TIMEOUT']);
  } finally { slow.close(); }
  const quota = world({ psi: () => ({ status: 429, body: {} }) });
  try {
    await quota.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    assert.equal((await quota.settled()).mobile.error_code, 'QUOTA');
  } finally { quota.close(); }
  const unpublished = world({ deployed: null });
  try { assert.equal((await unpublished.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).j.code, 'NOT_PUBLISHED'); } finally { unpublished.close(); }
  const stale = world({ lighthouse: [{ project_id: P, strategy: 'mobile', status: 'running', started_at: new Date(Date.now() - 10 * 60_000).toISOString() }] });
  try {
    const j = (await stale.call('GET', `/api/projects/${P}/lighthouse`, 'owner')).j;
    assert.equal(j.mobile.status, 'failed');
    assert.equal(j.mobile.error_code, 'TIMEOUT');
    assert.equal(j.desktop, null);
  } finally { stale.close(); }
});

test('Lighthouse: 10 clics por hora por proyecto; el 11.º → 429', async () => {
  const w = world();
  try {
    for (let i = 0; i < 10; i++) { assert.equal((await w.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).s, 202); await w.settled(); }
    assert.equal((await w.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).s, 429);
  } finally { w.close(); }
});

test('visitRange y psiScores: 30 días por defecto, tope de 366; calificaciones faltantes quedan vacías', () => {
  assert.deepEqual(visitRange({}, '2026-11-30'), { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(visitRange({ from: '2025-01-01', to: '2026-11-30' }), null);
  assert.equal(visitRange({ from: 'ayer', to: '2026-11-30' }), null);
  assert.deepEqual(psiScores({}), { perf_score: null, a11y_score: null, best_practices_score: null, seo_score: null, lcp_ms: null, tbt_ms: null, cls: null, ttfb_ms: null });
  assert.equal(summarizeVisits([], { from: '2026-11-30', to: '2026-11-30' }).days.length, 1);
});
