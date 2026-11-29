import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { fakeDb } from './fakeDb.js';
import { registerAnaliticas } from './routes/analiticas.js';
import { connectStep, injectHeadTag, searchConsoleClient, serviceAccount, signedAssertion, verifyTag } from './searchConsole.js';
import { deployStaticSite } from './staticPublish.js';

// B9c: lo que importa es que (1) solo un código limpio llega al HTML publicado, (2) no se le pide a Google verificar antes de publicar
// con la etiqueta, (3) el sitemap se manda solo si existe, y (4) nadie fuera del dueño o el equipo lo toca.
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { email: 'wyrd@nebu.iam.gserviceaccount.com', key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const URL_ = 'https://nebu-x.vercel.app/';
const TOKEN = 'AbC_123-xyz456';

test('la firma del permiso es un JWT RS256 válido con los dos permisos', () => {
  const [h, b, sig] = signedAssertion(SA, 1_700_000_000_000).split('.');
  assert.ok(crypto.createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, sig, 'base64url'));
  const body = JSON.parse(Buffer.from(b, 'base64url').toString());
  assert.equal(body.iss, SA.email);
  assert.match(body.scope, /siteverification .*webmasters$/);
  assert.equal(body.exp - body.iat, 3600);
});

test('serviceAccount: sin llave o rota = null', () => {
  assert.equal(serviceAccount(undefined), null);
  assert.equal(serviceAccount('{oops'), null);
  assert.equal(serviceAccount('{"client_email":"a"}'), null);
  assert.deepEqual(serviceAccount(JSON.stringify({ client_email: 'a', private_key: 'k' })), { email: 'a', key: 'k' });
});

test('verifyTag: solo un código limpio entra al HTML', () => {
  assert.equal(verifyTag(TOKEN), `<meta name="google-site-verification" content="${TOKEN}" />`);
  for (const bad of [null, '', 'a"><script>x</script>', 'short']) assert.equal(verifyTag(bad), null);
});

test('injectHeadTag: antes de </head>; sin head, al principio', () => {
  assert.equal(injectHeadTag('<html><HEAD><title>x</title></HEAD></html>', '<m>'), '<html><HEAD><title>x</title><m></HEAD></html>');
  assert.equal(injectHeadTag('<p>hola</p>', '<m>'), '<m><p>hola</p>');
});

/** Google de mentira: registra las llamadas y contesta según la ruta. */
function fakeGoogle(over = {}) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push(`${opts.method ?? 'GET'} ${u.host}${u.pathname}`);
    const key = Object.keys(over).find((k) => `${opts.method ?? 'GET'} ${u.pathname}`.startsWith(k));
    const r = key ? over[key](opts) : u.host === 'oauth2.googleapis.com' ? { status: 200, body: { access_token: 'at', expires_in: 3600 } }
      : u.pathname.endsWith('/token') ? { status: 200, body: { method: 'META', token: `<meta name="google-site-verification" content="${TOKEN}">` } }
      : u.pathname.includes('/webResource/') && (opts.method ?? 'GET') === 'GET' ? { status: 200, body: { owners: ['wyrd@nebu.iam.gserviceaccount.com'] } }
      : u.pathname.includes('/webResource/') ? { status: 200, body: JSON.parse(opts.body) }
      : { status: 200, body: {} };
    return { status: r.status, ok: r.status < 300, json: async () => r.body };
  };
  return { calls, client: searchConsoleClient({ sa: SA, fetchImpl }) };
}

test('paso 1: sin código → lo pide y queda «falta publicar», sin verificar', async () => {
  const g = fakeGoogle();
  const s = await connectStep({ client: g.client, url: URL_, state: null, lastDeployedAt: '2026-11-29T10:00:00+00:00', hasSitemap: true, now: () => '2026-11-29T12:00:00.000Z' });
  assert.deepEqual(s, { site: URL_, token: TOKEN, tokenAt: '2026-11-29T12:00:00.000Z', status: 'needs_publish', at: '2026-11-29T12:00:00.000Z' });
  assert.ok(!g.calls.some((c) => c.includes('webResource')));
});

test('con código pero publicado ANTES del código → sigue «falta publicar» y no llama a Google', async () => {
  const g = fakeGoogle();
  const state = { site: URL_, token: TOKEN, tokenAt: '2026-11-29T12:00:00.000Z', status: 'needs_publish' };
  const s = await connectStep({ client: g.client, url: URL_, state, lastDeployedAt: '2026-11-29T11:59:00+00:00', hasSitemap: true });
  assert.equal(s.status, 'needs_publish');
  assert.equal(g.calls.length, 0);
});

test('publicado después → verifica, da de alta y manda el sitemap', async () => {
  const g = fakeGoogle();
  const state = { site: URL_, token: TOKEN, tokenAt: '2026-11-29T12:00:00.000Z', status: 'needs_publish' };
  const s = await connectStep({ client: g.client, url: URL_, state, lastDeployedAt: '2026-11-29T12:05:00+00:00', hasSitemap: true });
  assert.equal(s.status, 'connected');
  assert.equal(s.sitemap, 'sent');
  assert.deepEqual(g.calls.slice(1), [
    'POST www.googleapis.com/siteVerification/v1/webResource',
    `PUT searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(URL_)}`,
    `PUT searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(URL_)}/sitemaps/${encodeURIComponent(`${URL_}sitemap.xml`)}`,
  ]);
});

test('sin sitemap → conecta sin mandarlo; Google rechaza la verificación → «falló» con su mensaje', async () => {
  const state = { site: URL_, token: TOKEN, tokenAt: '2026-11-29T12:00:00.000Z' };
  const g = fakeGoogle();
  const s = await connectStep({ client: g.client, url: URL_, state, lastDeployedAt: '2026-11-29T12:05:00+00:00', hasSitemap: false });
  assert.equal(s.status, 'connected');
  assert.equal(s.sitemap, null);
  assert.ok(!g.calls.some((c) => c.includes('sitemaps')));
  const bad = fakeGoogle({ 'POST /siteVerification/v1/webResource': () => ({ status: 400, body: { error: { message: 'The necessary verification token could not be found on your site.' } } }) });
  const f = await connectStep({ client: bad.client, url: URL_, state, lastDeployedAt: '2026-11-29T12:05:00+00:00', hasSitemap: true });
  assert.equal(f.status, 'failed');
  assert.match(f.error, /verification token could not be found/);
  assert.equal(f.token, TOKEN);   // el código se queda: volver a publicar y reintentar
});

test('la dirección cambió (dominio nuevo) → pide código nuevo para la nueva', async () => {
  const g = fakeGoogle();
  const s = await connectStep({ client: g.client, url: 'https://juul.com/', state: { site: URL_, token: 'OldOld12345', tokenAt: '2026-11-01T00:00:00Z', status: 'connected' }, lastDeployedAt: '2026-11-29T12:05:00+00:00', hasSitemap: true });
  assert.equal(s.site, 'https://juul.com/');
  assert.equal(s.status, 'needs_publish');
});

test('addOwner conserva a los dueños que ya estaban', async () => {
  const g = fakeGoogle();
  const r = await g.client.addOwner(URL_, 'cliente@gmail.com');
  assert.deepEqual(r.body.owners, ['wyrd@nebu.iam.gserviceaccount.com', 'cliente@gmail.com']);
});

test('publicar: la etiqueta va solo en el <head> de index.html', async () => {
  const sent = new Map();
  const vercel = {
    token: 't', apiUrl: (p) => `https://api.vercel.test${p}`,
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/v2/files')) { sent.set(opts.headers['x-vercel-digest'], Buffer.from(opts.body).toString()); return { ok: true, status: 200, json: async () => ({}) }; }
      if (url.includes('/v13/deployments') && opts?.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'd1', url: 'nebu-x.vercel.app', readyState: 'READY' }) };
      return { ok: true, status: 200, json: async () => ({ id: 'd1', url: 'nebu-x.vercel.app', readyState: 'READY' }) };
    },
  };
  const texts = { 'index.html': '<html><head></head><body>a</body></html>', 'otra.html': '<html><head></head><body>b</body></html>' };
  const r = await deployStaticSite({ projectId: 'p', rows: Object.keys(texts).map((path) => ({ path, content_type: 'text/html' })), readBytes: async (row) => Buffer.from(texts[row.path]), vercel, sleep: async () => {}, homeHeadTag: verifyTag(TOKEN) });
  assert.equal(r.ok, true, JSON.stringify(r.body));
  const bodies = [...sent.values()];
  assert.ok(bodies.includes(`<html><head><meta name="google-site-verification" content="${TOKEN}" /></head><body>a</body></html>`));
  assert.ok(bodies.includes(texts['otra.html']));
});

// Rutas: quién puede y qué se guarda.
const P = '11111111-2222-3333-4444-555555555555';
async function routes({ state = null, deployedAt = '2026-11-29T12:05:00+00:00', sitemap = true, client = fakeGoogle().client } = {}) {
  const db = fakeDb({
    forge_projects: [{ id: P, user_id: 'owner', kind: 'static', deployment_url: 'nebu-x.vercel.app', last_deployed_at: deployedAt, search_console: state }],
    profiles: [{ id: 'owner', role: 'cliente' }, { id: 'cli', role: 'cliente' }, { id: 'dev1', role: 'dev' }],
    forge_domains: [], forge_lighthouse: [],
    forge_site_files: sitemap ? [{ project_id: P, path: 'sitemap.xml' }] : [],
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  registerAnaliticas(app, { supabaseAdmin: db, logSitio: () => {}, requirePlatformAdmin: async () => false, searchConsole: () => client });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/projects/${P}/search-console`;
  const call = async (who, path = '', body) => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-user': who, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  return { call, db, close: () => server.close() };
}

test('rutas: un cliente ajeno no entra; el dueño conecta en dos pasos y queda guardado', async () => {
  const w = await routes();
  try {
    assert.equal((await w.call('cli')).status, 403);
    assert.equal((await w.call('cli', '', {})).status, 403);
    const g = await w.call('owner');
    assert.equal(g.body.url, URL_);
    assert.equal(g.body.state, null);
    const s1 = await w.call('owner', '', {});
    assert.equal(s1.body.state.status, 'needs_publish');
    // Se publica después del código:
    w.db._store.forge_projects[0].last_deployed_at = new Date(Date.now() + 60_000).toISOString();
    const s2 = await w.call('dev1', '', {});
    assert.equal(s2.body.state.status, 'connected');
    assert.equal(s2.body.state.sitemap, 'sent');
    assert.equal(w.db._store.forge_projects[0].search_console.status, 'connected');
    assert.equal((await w.call('owner', '/owner', { email: 'no-es-correo' })).status, 400);
    assert.deepEqual((await w.call('owner', '/owner', { email: 'Cliente@Gmail.com' })).body.owners, ['wyrd@nebu.iam.gserviceaccount.com', 'cliente@gmail.com']);
  } finally { w.close(); }
});

test('rutas: sin llave de Google en el servidor → NOT_CONFIGURED; dueño sin conectar no agrega dueños', async () => {
  const w = await routes({ client: null });
  try {
    assert.equal((await w.call('owner')).body.configured, false);
    const r = await w.call('owner', '', {});
    assert.equal(r.status, 503);
    assert.equal(r.body.error, 'NOT_CONFIGURED');
  } finally { w.close(); }
  const w2 = await routes();
  try { assert.equal((await w2.call('owner', '/owner', { email: 'a@b.co' })).body.error, 'NOT_CONNECTED'); } finally { w2.close(); }
});
