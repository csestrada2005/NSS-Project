import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createStaticDeploy, prepareStaticFiles, scanSecrets } from './staticPublish.js';

// Publicar un sitio importado (A3, 2026-11-10; desde CF4 solo en el servidor de sitios de Cloudflare). Lo que importa: un secreto
// o un sitio roto se detienen ANTES de publicar, lo interno (.md) no sale, y la ruta solo atiende proyectos 'static' del dueño
// con dominio. Las llaves falsas se fabrican aquí al ejecutar: el repo no lleva ninguna.
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role) => `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ iss: 'supabase', role })}.${'s'.repeat(20)}`;
const fake = {
  stripe: () => ['sk', '_li', 've_', 'a1B2c3D4e5F6g7H8i9J0'].join(''),
  anthropic: () => ['sk', '-ant-', 'api03-', 'x'.repeat(30)].join(''),
  aws: () => ['AK', 'IA', 'ABCDEFGHIJKLMNOP'].join(''),
  github: () => ['gh', 'p_', 'a'.repeat(36)].join(''),
  pem: () => ['-----BEGIN ', 'RSA PRIV', 'ATE KEY-----'].join(''),
};

const row = (path, content_type = 'text/html', stored_in = 'files') => ({ path, content_type, stored_in });
const SITE = {
  'index.html': Buffer.from('<!doctype html><title>t</title>'),
  'LEEME.md': Buffer.from('# hola'),
  'api/x.js': Buffer.from('export default () => 1'),
  'assets/m.fbx': Buffer.from([1, 2, 3, 4]),
};
const rowsOf = (site) => Object.keys(site).map((p) => row(p, p.endsWith('.html') ? 'text/html' : p.endsWith('.js') ? 'text/javascript' : p.endsWith('.json') ? 'application/json' : p.endsWith('.md') ? 'text/markdown' : 'application/octet-stream', p.endsWith('.fbx') ? 'bucket' : 'files'));
const prep = (site, extra = {}) => prepareStaticFiles({ projectId: 'p1', rows: rowsOf(site), readBytes: async (r) => site[r.path] ?? null, ...extra });

test('scanSecrets: marca llaves secretas conocidas y la de rol de servicio; NO la anónima; nunca devuelve el valor', () => {
  const files = [
    { path: 'a.js', text: `var k = "${fake.stripe()}";` },
    { path: 'b.html', text: `<script>const c = {k:"${fake.anthropic()}"}</script>` },
    { path: 'c.js', text: `x("${fake.aws()}") // ${fake.github()}` },
    { path: 'd.txt', text: `${fake.pem()}\nMIIE...` },
    { path: 'e.js', text: `const sb = createClient(url, "${jwt('service_role')}")` },
    { path: 'f.js', text: `const sb = createClient(url, "${jwt('anon')}")` },       // la llave pública es normal
    { path: 'g.js', text: 'const pk = "pk_test_1234567890abcdefghij"; /* nada secreto */' },
  ];
  const found = scanSecrets(files);
  assert.deepEqual(found.map((f) => `${f.path}:${f.identifier}`).sort(), [
    'a.js:stripe_secret', 'b.html:anthropic_key', 'c.js:aws_access_key', 'c.js:github_token', 'd.txt:private_key', 'e.js:service_role',
  ]);
  assert.ok(found.every((f) => f.severity === 'grave' && f.kind === 'static_secret'));
  const dump = JSON.stringify(found);
  for (const secret of [fake.stripe(), fake.anthropic(), fake.aws(), fake.github(), jwt('service_role')]) assert.equal(dump.includes(secret), false);
  assert.deepEqual(scanSecrets([{ path: 'ok.js', text: 'const a = 1; // sitio limpio' }]), []);
});

test('A5: los .md (NOTAS.md) NO se publican; los .txt (robots.txt) sí', async () => {
  const site = { ...SITE, 'NOTAS.md': Buffer.from('interno'), 'docs/Guia.MD': Buffer.from('x'), 'robots.txt': Buffer.from('User-agent: *') };
  const r = await prep(site);
  assert.equal(r.ok, true);
  const files = r.files.map((f) => f.path);
  assert.ok(files.includes('robots.txt') && files.includes('index.html'));
  assert.equal(files.some((n) => /.md$/i.test(n)), false, files.join());
});

test('un secreto en el sitio BLOQUEA (422 con hallazgos, sin el valor)', async () => {
  const r = await prep({ ...SITE, 'index.html': Buffer.from(`<script>var k="${fake.stripe()}"</script>`) });
  assert.deepEqual([r.ok, r.status, r.body.error], [false, 422, 'security']);
  assert.deepEqual(r.body.findings.map((f) => [f.path, f.identifier, f.severity]), [['index.html', 'stripe_secret', 'grave']]);
  assert.equal(JSON.stringify(r.body).includes(fake.stripe()), false);
});

test('un secreto en un archivo GRANDE del almacén, o en .xml, también se detecta', async () => {
  const big = { ...SITE, 'assets/app.js': Buffer.from(`/* ${'x'.repeat(400_000)} */ var k="${fake.anthropic()}";`) };
  const rows = [...rowsOf(big).filter((r) => r.path !== 'assets/app.js'), row('assets/app.js', 'text/javascript', 'bucket')];
  const r = await prepareStaticFiles({ projectId: 'p1', rows, readBytes: async (x) => big[x.path] });
  assert.deepEqual([r.ok, r.status, r.body.findings?.[0]?.path], [false, 422, 'assets/app.js']);
  const xml = { ...SITE, 'sitemap.xml': Buffer.from('<k>' + fake.stripe() + '</k>') };
  const rows2 = [...rowsOf(xml).filter((r) => r.path !== 'sitemap.xml'), row('sitemap.xml', 'application/xml')];
  assert.equal((await prepareStaticFiles({ projectId: 'p1', rows: rows2, readBytes: async (x) => xml[x.path] })).status, 422);
});

test('sin index.html o con un archivo que falta en el almacén: error claro', async () => {
  const { 'index.html': _omit, ...noIndex } = SITE;
  const a = await prep(noIndex);
  assert.deepEqual([a.ok, a.status, a.body.code], [false, 400, 'NO_INDEX']);
  const b = await prepareStaticFiles({ projectId: 'p1', rows: rowsOf(SITE), readBytes: async (r) => (r.path === 'assets/m.fbx' ? null : SITE[r.path]) });
  assert.deepEqual([b.ok, b.status, b.body.code], [false, 502, 'MISSING_FILE']);
  assert.match(b.body.error, /assets\/m\.fbx/);
});

test('W5: con dominio propio, lo publicado cambia SOLO las direcciones *.vercel.app de este proyecto por el dominio', async () => {
  const site = {
    'index.html': Buffer.from('<meta property="og:image" content="https://nebu-p1.vercel.app/foto.jpg"><link rel="canonical" href="https://nebu-p1-abc-nebu-studio.vercel.app/"><a href="https://nebu-p10.vercel.app/">otro</a>'),
    'sitemap.xml': Buffer.from('<loc>https://nebu-p1.vercel.app/</loc>'),
    'assets/m.fbx': Buffer.from('https://nebu-p1.vercel.app/'),   // binario: no se toca
  };
  const rows = [row('index.html'), row('sitemap.xml', 'application/xml'), row('assets/m.fbx', 'application/octet-stream', 'bucket')];
  const out = async (ownOrigin) => {
    const r = await prepareStaticFiles({ projectId: 'p1', rows, readBytes: async (x) => site[x.path], ownOrigin });
    assert.equal(r.ok, true);
    return Object.fromEntries(r.files.map((f) => [f.path, f.bytes.toString()]));
  };
  for (let i = 0; i < 2; i++) {
    const o = await out('https://mi-dominio.test');
    assert.equal(o['index.html'], '<meta property="og:image" content="https://mi-dominio.test/foto.jpg"><link rel="canonical" href="https://mi-dominio.test/"><a href="https://nebu-p10.vercel.app/">otro</a>');
    assert.equal(o['sitemap.xml'], '<loc>https://mi-dominio.test/</loc>');
    assert.equal(o['assets/m.fbx'], 'https://nebu-p1.vercel.app/');
  }
  assert.equal((await out(null))['sitemap.xml'], '<loc>https://nebu-p1.vercel.app/</loc>');   // sin dominio: tal cual
  assert.equal(site['index.html'].toString().includes('nebu-p1.vercel.app'), true);           // lo guardado no cambia
});

// ---------------------------------------------------------------------------
// El middleware de POST /api/deploy/:projectId
// ---------------------------------------------------------------------------
const okCf = () => { const got = []; return { got, publish: async (a) => { got.push(a); return { files: a.files.length }; } }; };
async function startRoute({ beforeDeploy = null, kind = 'static', owner = true, kindThrows = false, site = SITE, cf = okCf(), origin = 'https://uno.com' } = {}) {
  const saved = [];
  let ownerCalls = 0;
  const mw = createStaticDeploy({
    getKind: async () => { if (kindThrows) throw new Error('db'); return kind; },
    requireOwner: async (_req, res) => { ownerCalls++; if (!owner) { res.status(403).json({ error: 'Forbidden' }); return false; } return true; },
    listSiteFiles: async () => rowsOf(site),
    readBytes: async (_id, r) => site[r.path] ?? null,
    saveDeployment: async (id, url) => { saved.push([id, url]); },
    beforeDeploy,
    cf: () => cf,
    ownOriginFor: async () => origin,
  });
  const app = express();
  app.post('/api/deploy/:projectId', mw);
  app.post('/api/deploy/:projectId', (_req, res) => res.json({ camino: 'generado' }));      // el endpoint de siempre
  const server = http.createServer(app).listen(0);
  const post = () => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method: 'POST', path: '/api/deploy/p1' }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, j: JSON.parse(b) }));
    });
    req.on('error', reject); req.end();
  });
  return { post, saved, cf, ownerCalls: () => ownerCalls, close: () => server.close() };
}

test('A5: antes de publicar corre beforeDeploy (librería de la base); si falla, publicar sigue', async () => {
  const calls = [];
  const a = await startRoute({ beforeDeploy: async (id) => { calls.push(id); } });
  const b = await startRoute({ beforeDeploy: async () => { throw new Error('storage caído'); } });
  const g = await startRoute({ kind: 'generated', beforeDeploy: async () => { calls.push('generado'); } });
  try {
    assert.equal((await a.post()).s, 200);
    assert.equal((await b.post()).s, 200);
    await g.post();
    assert.deepEqual(calls, ['p1']);   // un proyecto generado no pasa por aquí
  } finally { a.close(); b.close(); g.close(); }
});

test('ruta: un proyecto generado (o sin poder saber el tipo) pasa al endpoint de siempre, sin publicar ni tocar al dueño', async () => {
  for (const opts of [{ kind: 'generated' }, { kind: null }, { kindThrows: true }]) {
    const r = await startRoute(opts);
    try {
      assert.deepEqual((await r.post()).j, { camino: 'generado' });
      assert.equal(r.cf.got.length, 0);
      assert.equal(r.ownerCalls(), 0);
    } finally { r.close(); }
  }
});

test('ruta: publica en el servidor de sitios con su dominio; sin dominio 409; sin servicio 503; fallo de Cloudflare con su motivo', async () => {
  const ok = await startRoute();
  try {
    const r = await ok.post();
    assert.deepEqual([r.s, r.j], [200, { url: 'https://uno.com', deploymentId: null }]);
    assert.deepEqual(ok.saved, [['p1', 'https://uno.com']]);
    assert.ok(ok.cf.got[0].files.some((f) => f.path === 'index.html'), 'van los archivos preparados');
    assert.ok(ok.cf.got[0].fallback404.length > 0);
  } finally { ok.close(); }
  const none = await startRoute({ origin: null });
  try { const r = await none.post(); assert.deepEqual([r.s, r.j.code], [409, 'NO_DOMAIN']); assert.equal(none.cf.got.length, 0); } finally { none.close(); }
  const off = await startRoute({ cf: null });
  try { assert.deepEqual([(await off.post()).s, off.saved], [503, []]); } finally { off.close(); }
  const failing = await startRoute({ cf: { publish: async () => { throw Object.assign(new Error('r2 put 403'), { code: 'R2_WRITE_FAILED' }); } } });
  try {
    const f = await failing.post();
    assert.equal(f.s, 502);
    assert.match(f.j.error, /\(r2 put 403\)/, 'CF2: el motivo de Cloudflare llega a la pantalla');
    assert.deepEqual(failing.saved, []);
  } finally { failing.close(); }
});

test('ruta: ajeno 403 y secreto 422 con los hallazgos; sin publicar ni guardar nada', async () => {
  const other = await startRoute({ owner: false });
  try { const x = await other.post(); assert.equal(x.s, 403); assert.equal(other.cf.got.length, 0); assert.deepEqual(other.saved, []); } finally { other.close(); }
  const secret = await startRoute({ site: { ...SITE, 'index.html': Buffer.from(`<i>${fake.aws()}</i>`) } });
  try {
    const x = await secret.post();
    assert.deepEqual([x.s, x.j.error, x.j.findings[0].kind], [422, 'security', 'static_secret']);
    assert.equal(secret.cf.got.length, 0);
    assert.deepEqual(secret.saved, []);
  } finally { secret.close(); }
});
