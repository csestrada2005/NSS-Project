import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import express from 'express';
import { SANDBOX, createSitePreview, newToken, parseHost, previewHostProblem, readPreviewConfig, supabasePreviewStore } from './sitePreview.js';

// Vista previa en subdominio (A2a, 2026-11-10). El servidor de prueba imita el orden real de server.js: el middleware PRIMERO y después
// /vendor, /api/health, /api/* y la app (catch-all). Lo que se prueba es que una petición con Host de vista previa NO sale del middleware.
const ENV = { PREVIEW_HOST: 'preview.test', APP_URL: 'https://app.wyrd.test' };
const TOKEN = newToken();
const OTHER = newToken();
const INDEX = Buffer.from('<!doctype html><title>sitio</title>');
const CREATED = '2026-11-10T12:00:00.000Z';

function fakeSite() {
  const files = {
    'index.html': { content_type: 'text/html', stored_in: 'files', body: INDEX },
    'about/index.html': { content_type: 'text/html', stored_in: 'files', body: Buffer.from('about') },
    'app.js': { content_type: 'text/javascript', stored_in: 'files', body: Buffer.from('console.log(1)') },
    'evil.svg': { content_type: 'image/svg+xml', stored_in: 'files', body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>') },
    'assets/m.fbx': { content_type: 'application/octet-stream', stored_in: 'bucket', body: Buffer.from('0123456789') },
  };
  return {
    stat: async (p) => (files[p] ? { size_bytes: files[p].body.length, content_type: files[p].content_type, stored_in: files[p].stored_in, created_at: CREATED } : null),
    openText: async (p) => files[p]?.body ?? null,
    openObject: async (p, range) => {
      const f = files[p];
      if (!f) return null;
      const m = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
      if (!m) return { status: 200, contentLength: String(f.body.length), stream: Readable.from([f.body]) };
      const a = Number(m[1]), b = m[2] === '' ? f.body.length - 1 : Number(m[2]);
      return { status: 206, contentLength: String(b - a + 1), contentRange: `bytes ${a}-${b}/${f.body.length}`, stream: Readable.from([f.body.subarray(a, b + 1)]) };
    },
  };
}

async function start(env = ENV, { targets } = {}) {
  const logs = [];
  const targetMap = targets ?? { [TOKEN]: { projectId: 'p1', versionId: null, kind: 'preview' } };
  const sp = createSitePreview({ env, log: (l) => logs.push(l), resolveTarget: async (t) => targetMap[t] ?? null, makeSource: () => fakeSite() });
  const app = express();
  app.use(sp.middleware);                                              // PRIMERO, como en server.js
  app.use('/vendor', (_req, res) => res.send('VENDOR'));
  app.get('/api/health', (_req, res) => res.json({ ok: 'wyrd-health' }));
  app.post('/api/anything', (_req, res) => res.send('POST-API'));
  app.get('*', (_req, res) => res.send('<html>WYRD-APP</html>'));
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const call = ({ host, path = '/', method = 'GET', headers = {} }) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path, headers: { ...(host ? { host } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
  return { call, logs, sp, app, close: () => server.close() };
}
const H = `${TOKEN}.preview.test`;

test('parseHost: minúsculas, puerto, token con forma válida; lo demás es "ninguno" o token nulo', () => {
  assert.deepEqual(parseHost(`${TOKEN}.preview.test`, 'preview.test'), { kind: 'preview', token: TOKEN });
  assert.deepEqual(parseHost(`${TOKEN.toUpperCase()}.PREVIEW.test:8080`, 'preview.test'), { kind: 'preview', token: TOKEN });
  assert.deepEqual(parseHost('preview.test', 'preview.test'), { kind: 'preview', token: null });
  assert.deepEqual(parseHost('inventado.preview.test', 'preview.test'), { kind: 'preview', token: null });
  assert.deepEqual(parseHost(`a.${TOKEN}.preview.test`, 'preview.test'), { kind: 'preview', token: null });
  assert.deepEqual(parseHost('app.wyrd.test', 'preview.test'), { kind: 'none' });
  assert.deepEqual(parseHost('xpreview.test', 'preview.test'), { kind: 'none' });          // no es subdominio, solo termina igual
  assert.deepEqual(parseHost(undefined, 'preview.test'), { kind: 'none' });
  assert.deepEqual(parseHost('a.b', ''), { kind: 'none' });
});

test('newToken: 26 caracteres base32 en minúsculas y no se repite', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) { const t = newToken(); assert.match(t, /^[a-z2-7]{26}$/); seen.add(t); }
  assert.equal(seen.size, 500);
});

test('PREVIEW_HOST que es o cubre el host de la app se rechaza; uno aparte o hijo distinto, no', () => {
  assert.match(previewHostProblem('app.wyrd.test', ['app.wyrd.test']), /igual o cubre/);
  assert.match(previewHostProblem('wyrd.test', ['app.wyrd.test']), /igual o cubre/);
  assert.equal(previewHostProblem('preview.wyrd.test', ['app.wyrd.test']), null);
  assert.equal(previewHostProblem('previews.otro.app', ['app.wyrd.test']), null);
  assert.match(previewHostProblem('https://preview.test', []), /dominio válido/);
  assert.match(previewHostProblem('*.preview.test', []), /dominio válido/);
  assert.match(previewHostProblem('localhost', []), /dominio válido/);
  assert.equal(previewHostProblem('', ['x.test']), null);
});

test('config: aislamiento encendido por defecto; se apaga con off/0/false; avisa si comparte dominio', () => {
  assert.equal(readPreviewConfig(ENV).isolate, true);
  for (const v of ['off', 'OFF', '0', 'false', 'no']) assert.equal(readPreviewConfig({ ...ENV, PREVIEW_ISOLATE: v }).isolate, false);
  assert.equal(readPreviewConfig({ ...ENV, PREVIEW_ISOLATE: 'on' }).isolate, true);
  assert.equal(readPreviewConfig({ PREVIEW_HOST: 'preview.wyrd.test', APP_URL: 'https://app.wyrd.test' }).sharedDomain, true);
  assert.equal(readPreviewConfig({ PREVIEW_HOST: 'previews.otro.app', APP_URL: 'https://app.wyrd.test' }).sharedDomain, false);
  assert.deepEqual(readPreviewConfig({ ...ENV, RENDER_EXTERNAL_URL: 'https://x.onrender.com', PREVIEW_FRAME_ANCESTORS: 'https://a.test' }).frameAncestors, ['https://app.wyrd.test', 'https://x.onrender.com', 'https://a.test']);
});

test('SEGURIDAD: con Host de vista previa, /api/health, / , /vendor y POST /api NO llegan a la app', async () => {
  const w = await start();
  try {
    const health = await w.call({ host: H, path: '/api/health' });
    assert.equal(health.status, 404);
    assert.doesNotMatch(health.body, /wyrd-health/);
    const root = await w.call({ host: H, path: '/' });
    assert.equal(root.status, 200);
    assert.equal(root.body, INDEX.toString());                         // el index.html del SITIO, no la app
    assert.doesNotMatch(root.body, /WYRD-APP/);
    assert.doesNotMatch((await w.call({ host: H, path: '/vendor/x.js' })).body, /VENDOR/);
    const post = await w.call({ host: H, path: '/api/anything', method: 'POST' });
    assert.equal(post.status, 405);
    assert.doesNotMatch(post.body, /POST-API/);
    // El mismo servidor, con el Host de la app, sigue siendo la app.
    assert.match((await w.call({ host: 'app.wyrd.test', path: '/api/health' })).body, /wyrd-health/);
    assert.match((await w.call({ host: 'app.wyrd.test', path: '/' })).body, /WYRD-APP/);
    assert.match((await w.call({ host: 'app.wyrd.test', path: '/vendor/a.js' })).body, /VENDOR/);
  } finally { w.close(); }
});

test('el host de la app NO recibe las cabeceras de vista previa (ni ACAO:*, ni sandbox)', async () => {
  const w = await start();
  try {
    for (const path of ['/', '/api/health']) {
      const r = await w.call({ host: 'app.wyrd.test', path });
      assert.equal(r.headers['access-control-allow-origin'], undefined);
      assert.equal(r.headers['content-security-policy'], undefined);
      assert.equal(r.headers['x-robots-tag'], undefined);
    }
  } finally { w.close(); }
});

test('404 simple sin pistas: token inventado, host base, etiqueta rara, proyecto no servible', async () => {
  const w = await start();
  try {
    const bodies = new Set();
    for (const host of [`${OTHER}.preview.test`, 'preview.test', 'inventado.preview.test', `x.${TOKEN}.preview.test`]) {
      const r = await w.call({ host, path: '/' });
      assert.equal(r.status, 404, host);
      bodies.add(r.body);
      assert.equal(r.headers['set-cookie'], undefined);
    }
    assert.deepEqual([...bodies], ['No encontrado']);                  // el mismo texto para todos: no distingue existe/no existe
  } finally { w.close(); }
});

test('rutas peligrosas y archivos que no existen dan 404; "/" y "/dir/" caen en index.html', async () => {
  const w = await start();
  try {
    for (const path of ['/..%2f..%2fetc%2fpasswd', '/%2e%2e/x', '/a/../../b', '/%5c..%5cx', '/%00', '/nope.js', '/assets', '/.env', '/%E0%A4%A']) {
      const r = await w.call({ host: H, path });
      assert.equal(r.status, 404, path);
      assert.equal(r.body, 'No encontrado', path);
    }
    assert.equal((await w.call({ host: H, path: '/about/' })).body, 'about');
    assert.equal((await w.call({ host: H, path: '/?a=1' })).body, INDEX.toString());
  } finally { w.close(); }
});

test('CABECERAS (aislamiento encendido): sandbox exacto, ACAO:*, nosniff, noindex, sin Set-Cookie, en TODOS los archivos', async () => {
  const w = await start();
  try {
    const expectedCsp = `${SANDBOX}; frame-ancestors https://app.wyrd.test`;
    for (const path of ['/', '/app.js', '/evil.svg', '/assets/m.fbx', '/nope', '/..%2fx']) {
      const r = await w.call({ host: H, path });
      assert.equal(r.headers['content-security-policy'], expectedCsp, path);
      assert.equal(r.headers['access-control-allow-origin'], '*', path);
      assert.equal(r.headers['x-content-type-options'], 'nosniff', path);
      assert.match(r.headers['x-robots-tag'], /noindex/, path);
      assert.equal(r.headers['set-cookie'], undefined, path);
    }
    assert.doesNotMatch(SANDBOX, /allow-same-origin|allow-top-navigation/);
    assert.equal(SANDBOX, 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads');
    assert.equal((await w.call({ host: H, path: '/app.js' })).headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal((await w.call({ host: H, path: '/assets/m.fbx' })).headers['content-type'], 'application/octet-stream');
    const nope = await w.call({ host: H, path: '/', method: 'POST' });
    assert.equal(nope.status, 405);
    assert.equal(nope.headers['content-security-policy'], expectedCsp);   // también los errores
  } finally { w.close(); }
});

test('aislamiento APAGADO: sin sandbox ni ACAO (origen normal); lo demás se mantiene', async () => {
  const w = await start({ ...ENV, PREVIEW_ISOLATE: 'off' });
  try {
    const r = await w.call({ host: H, path: '/' });
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-security-policy'], undefined);
    assert.equal(r.headers['access-control-allow-origin'], undefined);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(w.sp.config().isolate, false);
  } finally { w.close(); }
});

test('ETag/304, HEAD sin cuerpo, Range 206 sobre archivos del almacén', async () => {
  const w = await start();
  try {
    const first = await w.call({ host: H, path: '/' });
    assert.match(first.headers.etag, /^W\/"\d+-[a-z0-9]+"$/);
    assert.equal(first.headers['cache-control'], 'no-cache');
    const again = await w.call({ host: H, path: '/', headers: { 'if-none-match': first.headers.etag } });
    assert.deepEqual([again.status, again.body], [304, '']);
    const head = await w.call({ host: H, path: '/', method: 'HEAD' });
    assert.deepEqual([head.status, head.body], [200, '']);
    const full = await w.call({ host: H, path: '/assets/m.fbx' });
    assert.deepEqual([full.status, full.body, full.headers['accept-ranges']], [200, '0123456789', 'bytes']);
    const part = await w.call({ host: H, path: '/assets/m.fbx', headers: { range: 'bytes=2-5' } });
    assert.deepEqual([part.status, part.body, part.headers['content-range']], [206, '2345', 'bytes 2-5/10']);
  } finally { w.close(); }
});

test('http detrás del proxy redirige a https; sólo para GET/HEAD', async () => {
  const w = await start();
  try {
    const r = await w.call({ host: H, path: '/app.js?x=1', headers: { 'x-forwarded-proto': 'http' } });
    assert.equal(r.status, 301);
    assert.equal(r.headers.location, `https://${H}/app.js?x=1`);
  } finally { w.close(); }
});

test('Host con mayúsculas y puerto funciona; la caché guarda el token y no repite la búsqueda', async () => {
  let lookups = 0;
  const logs = [];
  const sp = createSitePreview({ env: ENV, log: (l) => logs.push(l), resolveTarget: async () => { lookups++; return { projectId: 'p1', versionId: null, kind: 'preview' }; }, makeSource: () => fakeSite() });
  const app = express();
  app.use(sp.middleware);
  const server = http.createServer(app).listen(0);
  const get = (path) => new Promise((resolve) => http.get({ port: server.address().port, path, headers: { host: `${TOKEN.toUpperCase()}.Preview.Test:443` } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }));
  try {
    assert.equal(await get('/'), 200);
    assert.equal(await get('/app.js'), 200);
    assert.equal(lookups, 1);
    // El registro NO lleva el token completo: sólo sus 6 primeros caracteres.
    assert.ok(logs.every((l) => !l.includes(TOKEN) && l.includes(`${TOKEN.slice(0, 6)}…`)), logs.join('\n'));
  } finally { server.close(); }
});

test('si PREVIEW_HOST es el host de la app, las previews se APAGAN y la app sigue intacta', async () => {
  const w = await start({ PREVIEW_HOST: 'app.wyrd.test', APP_URL: 'https://app.wyrd.test' });
  try {
    assert.equal(w.sp.config().enabled, false);
    assert.match((await w.call({ host: 'app.wyrd.test', path: '/api/health' })).body, /wyrd-health/);
    assert.match((await w.call({ host: `${TOKEN}.app.wyrd.test`, path: '/' })).body, /WYRD-APP/);   // no se sirve como preview
  } finally { w.close(); }
});

test('sin PREVIEW_HOST el middleware no hace nada', async () => {
  const w = await start({ APP_URL: 'https://app.wyrd.test' });
  try {
    assert.equal(w.sp.config().enabled, false);
    assert.match((await w.call({ host: H, path: '/' })).body, /WYRD-APP/);
  } finally { w.close(); }
});

test('si la base truena responde 502 simple y no se cuelga ni cae a la app', async () => {
  const sp = createSitePreview({ env: ENV, log: () => {}, resolveTarget: async () => { throw new Error('db caída'); }, makeSource: () => fakeSite() });
  const app = express();
  app.use(sp.middleware);
  app.get('*', (_req, res) => res.send('WYRD-APP'));
  const server = http.createServer(app).listen(0);
  try {
    const r = await new Promise((resolve) => http.get({ port: server.address().port, path: '/', headers: { host: H } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, b })); }));
    assert.deepEqual([r.s, r.b], [502, 'No disponible']);
  } finally { server.close(); }
});

test('GET /api/projects/:id/static-preview: dueño, mismo token cada vez, 409 si no es static, aviso sin PREVIEW_HOST', async () => {
  const state = { calls: 0, kind: 'static' };
  const ensureHost = async (id) => (id === 'nope' ? null : { projectKind: state.kind, token: state.kind === 'static' ? TOKEN : null, n: ++state.calls });
  const requireOwner = async (req, res, id) => { if (req.headers['x-user'] !== 'dueño') { res.status(403).json({ error: 'Forbidden' }); return false; } return id === id; };
  const build = (env) => {
    const sp = createSitePreview({ env, log: () => {}, resolveTarget: async () => null, makeSource: () => fakeSite() });
    const app = express();
    sp.registerApi(app, { requireOwner, ensureHost });
    return app;
  };
  const get = (server, path, headers = { 'x-user': 'dueño' }) => new Promise((resolve) => http.get({ port: server.address().port, path, headers }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, j: JSON.parse(b) })); }));
  const s1 = http.createServer(build(ENV)).listen(0);
  const s2 = http.createServer(build({ APP_URL: 'https://app.wyrd.test' })).listen(0);
  const s3 = http.createServer(build({ ...ENV, PREVIEW_ISOLATE: 'off' })).listen(0);
  try {
    const a = await get(s1, '/api/projects/p1/static-preview');
    assert.deepEqual(a.j, { available: true, url: `https://${TOKEN}.preview.test/`, isolated: true });
    assert.deepEqual((await get(s1, '/api/projects/p1/static-preview')).j, a.j);
    assert.equal((await get(s1, '/api/projects/p1/static-preview', { 'x-user': 'otro' })).s, 403);
    assert.equal((await get(s1, '/api/projects/nope/static-preview')).s, 404);
    assert.equal((await get(s3, '/api/projects/p1/static-preview')).j.isolated, false);
    assert.deepEqual((await get(s2, '/api/projects/p1/static-preview')).j, { available: false, reason: 'NO_PREVIEW_HOST' });
    state.kind = 'generated';
    const g = await get(s1, '/api/projects/p1/static-preview');
    assert.deepEqual([g.s, g.j.code], [409, 'NOT_STATIC']);
  } finally { s1.close(); s2.close(); s3.close(); }
});

test('GET /api/projects/:id/static-pages: solo el dueño, solo páginas .html (sin vendor/ ni wyrd/), ordenadas; 409 si no es static', async () => {
  const state = { kind: 'static' };
  const files = [{ path: 'wyrd/db.js' }, { path: 'vendor/supabase.js' }, { path: 'admin/panel.html' }, { path: 'index.html' }, { path: 'style.css' }, { path: 'admin.html' }, { path: 'logo.png' }];
  const ensureHost = async (id) => (id === 'nope' ? null : { projectKind: state.kind, token: TOKEN });
  const requireOwner = async (req, res) => { if (req.headers['x-user'] !== 'dueño') { res.status(403).json({ error: 'Forbidden' }); return false; } return true; };
  const sp = createSitePreview({ env: ENV, log: () => {}, resolveTarget: async () => null, makeSource: () => fakeSite() });
  const app = express();
  sp.registerApi(app, { requireOwner, ensureHost, listFiles: async () => files });
  const server = http.createServer(app).listen(0);
  const get = (path, headers = { 'x-user': 'dueño' }) => new Promise((resolve) => http.get({ port: server.address().port, path, headers }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, j: JSON.parse(b) })); }));
  try {
    assert.deepEqual((await get('/api/projects/p1/static-pages')).j, { pages: ['admin.html', 'index.html', 'admin/panel.html'] });
    assert.equal((await get('/api/projects/p1/static-pages', { 'x-user': 'otro' })).s, 403);
    assert.equal((await get('/api/projects/nope/static-pages')).s, 404);
    state.kind = 'generated';
    assert.equal((await get('/api/projects/p1/static-pages')).s, 409);
  } finally { server.close(); }
});

// ---------------------------------------------------------------------------
// La parte que habla con Supabase, con una base y un fetch falsos (la base real se prueba en el check).
// ---------------------------------------------------------------------------
function fakeDb(handlers) {
  return {
    from(table) {
      const f = {};
      const b = {
        select() { return b; },
        eq(k, v) { f[k] = v; return b; },
        is(k) { f[k] = null; return b; },
        insert(row) { return Promise.resolve(handlers[table].insert(row)); },
        maybeSingle() { return Promise.resolve(handlers[table].select(f)); },
      };
      return b;
    },
  };
}
const store = (handlers, fetchImpl) => supabasePreviewStore({ getDb: () => fakeDb(handlers), getSupabaseUrl: () => 'https://s.test', getServiceKey: () => 'KEY', fetchImpl });

test('resolveTarget: revocado, inexistente o proyecto que no es static → null; el bueno → destino', async () => {
  let host = { project_id: 'p1', kind: 'preview', version_id: null, revoked_at: null };
  let proj = { kind: 'static' };
  const s = store({ forge_site_hosts: { select: () => ({ data: host }) }, forge_projects: { select: () => ({ data: proj }) } });
  assert.deepEqual(await s.resolveTarget(TOKEN), { projectId: 'p1', versionId: null, kind: 'preview' });
  proj = { kind: 'generated' };
  assert.equal(await s.resolveTarget(TOKEN), null);
  proj = { kind: 'static' }; host = { ...host, revoked_at: '2026-11-10T00:00:00Z' };
  assert.equal(await s.resolveTarget(TOKEN), null);
  host = null;
  assert.equal(await s.resolveTarget(TOKEN), null);
  const broken = store({ forge_site_hosts: { select: () => ({ error: { message: 'boom' } }) } });
  await assert.rejects(() => broken.resolveTarget(TOKEN), /boom/);
});

test('ensureHost: crea el token una vez, resuelve la carrera (23505), no crea para proyectos que no son static', async () => {
  const inserts = [];
  let existing = null;
  let insertResult = { error: null };
  const handlers = {
    forge_projects: { select: () => ({ data: { id: 'p1', kind: 'static' } }) },
    forge_site_hosts: {
      select: () => ({ data: existing ? { token: existing } : null }),
      insert: (row) => { inserts.push(row); if (!insertResult.error) existing = row.token; return insertResult; },
    },
  };
  const s = store(handlers);
  const a = await s.ensureHost('p1');
  assert.equal(a.projectKind, 'static');
  assert.match(a.token, /^[a-z2-7]{26}$/);
  assert.equal(inserts.length, 1);
  assert.equal((await s.ensureHost('p1')).token, a.token);
  assert.equal(inserts.length, 1);                                      // la segunda vez lee, no inserta
  existing = null; insertResult = { error: { code: '23505', message: 'dup' } };
  const race = store({ ...handlers, forge_site_hosts: { select: (() => { let n = 0; return () => ({ data: ++n > 1 ? { token: 'z'.repeat(26) } : null }); })(), insert: () => insertResult } });
  assert.equal((await race.ensureHost('p1')).token, 'z'.repeat(26));    // otra petición ganó: se usa su token
  const bad = store({ ...handlers, forge_site_hosts: { select: () => ({ data: null }), insert: () => ({ error: { code: 'XX000', message: 'sin permiso' } }) } });
  await assert.rejects(() => bad.ensureHost('p1'), /sin permiso/);
  const gen = store({ forge_projects: { select: () => ({ data: { id: 'p1', kind: 'generated' } }) } });
  assert.deepEqual(await gen.ensureHost('p1'), { projectKind: 'generated', token: null });
  const none = store({ forge_projects: { select: () => ({ data: null }) } });
  assert.equal(await none.ensureHost('nope'), null);
});

test('openObject: llave codificada por tramo, Range y llave reenviados, 404 → null, el cuerpo se transmite', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, headers: init.headers });
    if (url.includes('falta')) return new Response('', { status: 404 });
    return new Response('2345', { status: 206, headers: { 'content-length': '4', 'content-range': 'bytes 2-5/10' } });
  };
  const src = store({}, fetchImpl).makeSource({ projectId: 'p 1', versionId: null });
  const o = await src.openObject('assets/Ñ (1).png', 'bytes=2-5');
  assert.equal(seen[0].url, 'https://s.test/storage/v1/object/authenticated/site-files/p%201/assets/%C3%91%20(1).png');
  assert.equal(seen[0].headers.Range, 'bytes=2-5');
  assert.equal(seen[0].headers.Authorization, 'Bearer KEY');
  assert.deepEqual([o.status, o.contentLength, o.contentRange], [206, '4', 'bytes 2-5/10']);
  let body = '';
  for await (const chunk of o.stream) body += chunk;
  assert.equal(body, '2345');
  assert.equal(await src.openObject('falta.png'), null);
  assert.equal(seen[1].headers.Range, undefined);
});
