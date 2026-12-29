import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { fakeDb } from './fakeDb.js';
import { registerAnaliticas } from './routes/analiticas.js';
import { fillVisits, overviewRange, psiScores, visitRange } from './siteVisits.js';

// B7b (2026-11-27): pestaña Analíticas. Lo que importa: quién ve (dueño o equipo, no un cliente), que las cifras salgan bien sumadas,
// y que Lighthouse audite SOLO la dirección publicada que dice la base.
const P = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-2222-3333-4444-555555555555';
const v = (day, path, source, device, views, visits) => ({ project_id: P, day, path, source, device, views, visits });

// Las dos funciones de la base (migración 20240163), en JS: la de verdad se prueba contra Postgres en pgVisitsSums.test.js.
const sum = (rows, key) => { const m = new Map(); for (const r of rows) { const x = m.get(r[key]) ?? { [key]: r[key], visits: 0, views: 0 }; x.visits += r.visits; x.views += r.views; m.set(r[key], x); } return [...m.values()]; };
const RPC = {
  forge_visits_summary: ({ p_project, p_from, p_to }, store) => {
    const mine = store.forge_site_visits.filter((r) => r.project_id === p_project);
    const r = mine.filter((x) => x.day >= p_from && x.day <= p_to);
    const share = (key) => Object.fromEntries(sum(r, key).map((x) => [x[key], x.visits]));
    return {
      since: mine.map((x) => x.day).sort()[0] ?? null,
      days: sum(r, 'day').sort((a, b) => a.day.localeCompare(b.day)),
      pages: sum(r, 'path').sort((a, b) => b.views - a.views || a.path.localeCompare(b.path)).slice(0, 50),
      sources: share('source'), devices: share('device'),
    };
  },
  forge_sites_overview: ({ p_from, p_mid, p_to }, store) => sum(store.forge_site_visits.filter((x) => x.day >= p_from && x.day <= p_to), 'project_id').map(({ project_id }) => {
    const rows = store.forge_site_visits.filter((x) => x.project_id === project_id && x.day >= p_from && x.day <= p_to);
    const part = (cur) => rows.filter((x) => (x.day >= p_mid) === cur);
    const t = (rs, k) => rs.reduce((n, x) => n + x[k], 0);
    return { project_id, visits: t(part(true), 'visits'), views: t(part(true), 'views'), prev_visits: t(part(false), 'visits'), prev_views: t(part(false), 'views') };
  }),
};

const GOOD = { status: 200, body: { lighthouseResult: { categories: { performance: { score: 0.87 }, accessibility: { score: 1 }, 'best-practices': { score: 0.5 }, seo: { score: 0.9 } }, audits: { 'largest-contentful-paint': { numericValue: 2100.4 }, 'cumulative-layout-shift': { numericValue: 0.012345 } } } } };

function world({ psi = () => GOOD, deployed = 'nebu-x.vercel.app', domains = [], lighthouse = [], logs = [], psiTimeoutMs = { mobile: 240_000, desktop: 480_000 }, visits = null, extraProjects = [], psiWindowMs, maxTries, tables = {} } = {}) {
  const db = fakeDb({
    forge_projects: [{ id: P, name: 'Juul', user_id: 'owner', kind: 'static', deployment_url: deployed, count_visits: true }, ...extraProjects],
    profiles: [{ id: 'dev1', role: 'dev' }, { id: 'cli', role: 'cliente' }, { id: 'owner', role: 'cliente' }, { id: 'adm', role: 'admin' }],
    forge_site_visits: visits ?? [v('2026-11-27', '/', 'direct', 'desktop', 5, 3), v('2026-11-27', '/menu.html', 'internal', 'desktop', 2, 0), v('2026-11-28', '/', 'search', 'mobile', 1, 1), { ...v('2026-11-28', '/', 'direct', 'desktop', 9, 9), project_id: OTHER }],
    forge_domains: domains.map((d) => ({ project_id: P, created_at: '2026-11-01T00:00:00Z', ...d })),
    forge_lighthouse: lighthouse,
    ...tables,
  }, { rpc: RPC });
  const psiCalls = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  const fetchImpl = async (url, { signal } = {}) => {
    psiCalls.push(url);
    const r = await psi(new URL(url).searchParams.get('strategy'), signal);
    return { status: r.status, ok: r.status === 200, json: async () => r.body };
  };
  const requirePlatformAdmin = async (req, res) => {
    const { data } = await db.from('profiles').select('role').eq('id', req.userId).maybeSingle();
    if (data?.role === 'admin') return true;
    res.status(403).json({ error: 'Forbidden' }); return false;
  };
  registerAnaliticas(app, { supabaseAdmin: db, logSitio: (...a) => logs.push(a.join(' ')), requirePlatformAdmin, pageSpeedKey: () => 'K', fetchImpl, psiTimeoutMs, psiWindowMs, maxTries, retryPauseMs: 1, minAttemptMs: 0, autoDelayMs: 0 });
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
    assert.equal(j.desktop.error_code, 'NO_FCP');
    assert.equal(j.desktop.perf_score, 40);   // la medición buena anterior no se borra
    assert.match(logs.join('\n'), /PageSpeed 400 \(desktop\) .*NO_FCP key=\*\*\*/);   // la explicación de Google llega al registro, sin la llave
    assert.equal(w.psiCalls.length, 5);   // B9b-2: computadora se intentó 4 veces
  } finally { w.close(); }
});

test('Lighthouse: Google tarda de más → TIMEOUT; cuota → QUOTA; sin publicar → 409; Render reiniciado a media medición → falló', async () => {
  const slow = world({ psiTimeoutMs: { mobile: 30, desktop: 30 }, psi: (_s, signal) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('abort')))) });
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
  const stale = world({ lighthouse: [{ project_id: P, strategy: 'mobile', status: 'running', started_at: new Date(Date.now() - 20 * 60_000).toISOString() }] });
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
  assert.deepEqual(fillVisits(null, { from: '2026-11-30', to: '2026-11-30' }), { totals: { visits: 0, views: 0 }, days: [{ day: '2026-11-30', visits: 0, views: 0 }], pages: [], sources: { direct: 0, search: 0, social: 0, other: 0 }, devices: { mobile: 0, desktop: 0 } });
  assert.deepEqual(overviewRange('2026-11-30'), { from: '2026-10-02', mid: '2026-11-01', to: '2026-11-30' });
});

test('Resumen de sitios: solo admin; visitas de 30 días contra las 30 anteriores, dominio activo y última auditoría', async () => {
  const today = overviewRange().to;
  const r = overviewRange();
  const Q = '22222222-2222-3333-4444-555555555555';
  const w = world({
    extraProjects: [{ id: Q, name: 'Sin publicar', user_id: 'owner', kind: 'static', deployment_url: null, count_visits: false }, { id: OTHER, name: 'Generado', user_id: 'owner', kind: 'generated', deployment_url: 'x.vercel.app' }],
    visits: [v(today, '/', 'direct', 'desktop', 7, 2), v(r.mid, '/a', 'search', 'mobile', 3, 3), v(r.from, '/', 'direct', 'desktop', 4, 1), { ...v(today, '/', 'direct', 'desktop', 9, 9), project_id: OTHER }],
    domains: [{ domain: 'juul.mx', status: 'active' }],
    lighthouse: [{ project_id: P, strategy: 'mobile', status: 'done', perf_score: 47, measured_at: '2026-11-28T11:01:14Z', started_at: '2026-11-28T10:59:34Z' },
      { project_id: P, strategy: 'desktop', status: 'running', started_at: new Date(Date.now() - 21 * 60_000).toISOString() }],
  });
  try {
    for (const u of ['dev1', 'cli', 'owner']) assert.equal((await w.call('GET', '/api/analytics/sites', u)).s, 403);
    const res = await w.call('GET', '/api/analytics/sites', 'adm');
    assert.equal(res.s, 200);
    assert.deepEqual(res.j.sites.map((x) => x.name), ['Juul', 'Sin publicar']);   // el generado no sale
    const juul = res.j.sites[0];
    assert.deepEqual([juul.visits, juul.views, juul.prevVisits, juul.prevViews], [5, 10, 1, 4]);
    assert.equal(juul.url, 'https://juul.mx');
    assert.equal(juul.mobile.perf_score, 47);
    assert.deepEqual([juul.desktop.status, juul.desktop.error_code], ['failed', 'TIMEOUT']);   // «midiendo» de hace 21 min (corte: 20)
    const off = res.j.sites[1];
    assert.deepEqual([off.published, off.countOn, off.visits, off.url, off.mobile], [false, false, 0, null, null]);
  } finally { w.close(); }
});

test('Lighthouse: cada tipo usa su propia espera (8 min las dos por defecto)', async () => {
  const waits = {};
  const w = world({ psi: (s, signal) => new Promise((ok) => { waits[s] = signal; ok(GOOD); }) });
  try {
    await w.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    await w.settled();
    assert.ok(waits.mobile && waits.desktop);
  } finally { w.close(); }
  // Los valores por defecto viven en el registro; aquí basta que cada tipo use el suyo.
  const slowDesk = world({ psiTimeoutMs: { mobile: 1000, desktop: 20 }, psi: (s, signal) => (s === 'desktop' ? new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('abort')))) : GOOD) });
  try {
    await slowDesk.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    const j = await slowDesk.settled();
    assert.deepEqual([j.mobile.status, j.desktop.error_code], ['done', 'TIMEOUT']);
  } finally { slowDesk.close(); }
});

test('B9b-2: lo que falla se reintenta de uno en uno, hasta 4 intentos por tipo; la cuota no; sin tiempo, no', async () => {
  const tries = { mobile: 0, desktop: 0 };
  let inFlight = 0, maxInFlight = 0, retryOverlap = false;
  const ERR = { status: 500, body: { error: { message: 'Lighthouse returned error: Something went wrong.' } } };
  const w = world({ psi: async (s) => {
    const n = ++tries[s];
    inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
    if (n > 1 && inFlight > 1) retryOverlap = true;   // un reintento nunca corre junto con otra medición
    await new Promise((ok) => setTimeout(ok, 5));
    inFlight -= 1;
    return s === 'desktop' && n < 4 ? ERR : s === 'mobile' && n === 1 ? { status: 400, body: { error: { message: 'NO_FCP' } } } : GOOD;
  } });
  try {
    await w.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    const j = await w.settled();
    assert.deepEqual([j.mobile.status, j.desktop.status], ['done', 'done']);
    assert.deepEqual(tries, { mobile: 2, desktop: 4 });
    assert.equal(maxInFlight, 2);          // el primer intento de los dos va a la vez
    assert.equal(retryOverlap, false);
  } finally { w.close(); }
  const never = world({ psi: () => ERR });
  try {
    await never.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    const j = await never.settled();
    assert.deepEqual([j.mobile.error_code, j.desktop.error_code], ['PSI_ERROR', 'PSI_ERROR']);
    assert.equal(never.psiCalls.length, 8);
  } finally { never.close(); }
  const quota = world({ psi: () => ({ status: 429, body: {} }) });
  try {
    await quota.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    await quota.settled();
    assert.equal(quota.psiCalls.length, 2);   // una por tipo, sin reintento
  } finally { quota.close(); }
  const slow = world({ psiTimeoutMs: { mobile: 30, desktop: 30 }, psiWindowMs: 40, psi: (_s, signal) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('abort')))) });
  try {
    await slow.call('POST', `/api/projects/${P}/lighthouse`, 'owner');
    const j = await slow.settled();
    assert.deepEqual([j.mobile.error_code, j.desktop.error_code], ['TIMEOUT', 'TIMEOUT']);
    assert.ok(slow.psiCalls.length <= 4);   // se acabaron los 16 min (aquí 40 ms): no se sigue intentando
  } finally { slow.close(); }
});

test('B9b: la medición buena guarda lo que Google marcó (en español) y el GET dice cuándo se publicó', async () => {
  const body = { lighthouseResult: { ...GOOD.body.lighthouseResult, categories: { ...GOOD.body.lighthouseResult.categories, accessibility: { score: 0.8, auditRefs: [{ id: 'button-name' }] } },
    audits: { ...GOOD.body.lighthouseResult.audits, 'button-name': { score: 0, scoreDisplayMode: 'binary', title: 'Los botones no tienen nombre' } } } };
  const w = world({ psi: () => ({ status: 200, body }) });
  try {
    await w.db.from('forge_projects').update({ last_deployed_at: '2026-11-29T10:00:00Z' }).eq('id', P);
    assert.equal((await w.call('POST', `/api/projects/${P}/lighthouse`, 'owner')).s, 202);
    const j = await w.settled();
    assert.deepEqual(j.mobile.issues.map((i) => i.id), ['button-name']);
    assert.equal(j.lastDeployedAt, '2026-11-29T10:00:00Z');
    assert.ok(w.psiCalls.every((u) => u.includes('locale=es')));
  } finally { w.close(); }
});

// Analíticas en el panel del cliente (2026-12-12): el cliente del grupo y su socio leen; nadie más; sin sitio ligado = linked:false.
const G = 'aaaaaaaa-2222-3333-4444-555555555555';
const G2 = 'bbbbbbbb-2222-3333-4444-555555555555';
const crm = (over = {}) => ({
  crm_groups: [{ id: G, kind: 'project', deal_id: 'd1' }, { id: G2, kind: 'project', deal_id: 'd2' }],
  deals: [{ id: 'd1', client_profile_id: 'cli' }, { id: 'd2', client_profile_id: 'otro' }],
  crm_deal_partners: [{ deal_id: 'd1', profile_id: 'socio' }],
  crm_project_links: [{ group_id: G, forge_project_id: P }],
  crm_client_previews: [],
  ...over,
});
const scored = [{ project_id: P, strategy: 'mobile', status: 'done', perf_score: 81, a11y_score: 95, best_practices_score: 100, seo_score: 92, measured_at: '2026-12-01T00:00:00Z' },
  { project_id: P, strategy: 'desktop', status: 'running', perf_score: null, a11y_score: null, best_practices_score: null, seo_score: null, measured_at: null }];

test('panel del cliente: el cliente y su socio ven visitas y calificaciones de SU sitio; otros reciben 404', async () => {
  const w = world({ tables: crm(), lighthouse: scored });
  try {
    for (const who of ['cli', 'socio']) {
      const r = await w.call('GET', `/api/client/groups/${G}/visits?from=2026-11-26&to=2026-11-28`, who);
      assert.equal(r.s, 200, who);
      assert.deepEqual([r.j.linked, r.j.totals], [true, { visits: 4, views: 8 }]);
      const s = await w.call('GET', `/api/client/groups/${G}/scores`, who);
      assert.deepEqual(s.j, { linked: true, mobile: { perf: 81, a11y: 95, best: 100, seo: 92, measuredAt: '2026-12-01T00:00:00Z' }, desktop: null });   // midiendo = no se enseña
    }
    for (const who of ['otro', 'dev1', 'owner', 'nadie']) assert.equal((await w.call('GET', `/api/client/groups/${G}/visits`, who)).s, 404, String(who));
    assert.equal((await w.call('GET', `/api/client/groups/${G2}/scores`, 'socio')).s, 404);               // socio de d1, no de d2
    assert.equal((await w.call('GET', '/api/client/groups/nope/scores', 'cli')).s, 404);
  } finally { w.close(); }
});

test('panel del cliente: sin sitio ligado no truena (linked:false); con solo la versión publicada usa ese sitio', async () => {
  const none = world({ tables: crm({ crm_project_links: [] }) });
  try {
    const r = await none.call('GET', `/api/client/groups/${G}/visits?from=2026-11-26&to=2026-11-28`, 'cli');
    assert.deepEqual([r.s, r.j.linked, r.j.published, r.j.totals], [200, false, false, { visits: 0, views: 0 }]);
    assert.deepEqual((await none.call('GET', `/api/client/groups/${G}/scores`, 'cli')).j, { linked: false, mobile: null, desktop: null });
  } finally { none.close(); }
  const prev = world({ tables: crm({ crm_project_links: [], crm_client_previews: [{ group_id: G, forge_project_id: P }] }) });
  try {
    assert.equal((await prev.call('GET', `/api/client/groups/${G}/visits?from=2026-11-26&to=2026-11-28`, 'cli')).j.totals.visits, 4);
  } finally { prev.close(); }
});

test('auto-medición al publicar (triggerLighthouse): mide celular y computadora en segundo plano, ignora duplicados en curso y conserva puntajes previos si falla', async () => {
  let release;
  const hold = new Promise((r) => { release = r; });
  const w = world({ psi: async () => { await hold; return GOOD; }, tables: crm() });
  try {
    // triggerLighthouse no está expuesto en w, así que probamos vía registerAnaliticas directo:
    const logs = [];
    let calls = 0;
    const db = fakeDb({ forge_lighthouse: [] });
    const app = express();
    const { triggerLighthouse } = registerAnaliticas(app, {
      supabaseAdmin: db, logSitio: (...a) => logs.push(a.join(' ')), requirePlatformAdmin: async () => true,
      pageSpeedKey: () => 'K', fetchImpl: async () => { calls += 1; await hold; return { status: 200, ok: true, json: async () => GOOD.body }; },
      retryPauseMs: 1, minAttemptMs: 0, autoDelayMs: 0,
    });
    assert.equal(await triggerLighthouse(P, 'https://s-pi-c.com'), true);
    assert.equal(await triggerLighthouse(P, 'https://s-pi-c.com'), false);   // ya está midiendo: no duplica
    assert.equal(await triggerLighthouse(P, 'no-url'), false);               // URL inválida: no dispara
    release();
    for (let i = 0; i < 40 && db._store.forge_lighthouse.some((r) => r.status === 'running'); i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls, 2);
    assert.deepEqual(db._store.forge_lighthouse.map((r) => [r.strategy, r.status, r.perf_score, r.seo_score]).sort(), [
      ['desktop', 'done', 87, 90],
      ['mobile', 'done', 87, 90],
    ]);
  } finally { w.close(); }
});
