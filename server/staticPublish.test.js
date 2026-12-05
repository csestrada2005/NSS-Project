import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { GENERIC_404, PUBLISH_DIR, createStaticDeploy, deployStaticSite, planStaticFiles, scanSecrets } from './staticPublish.js';

// Publicar un sitio importado (A3, 2026-11-10). Una Vercel falsa registra cada llamada: lo que importa es QUÉ se manda
// (todo bajo public/, sin buildCommand, sin tocar la raíz), EN QUÉ ORDEN (archivos antes del despliegue) y que un secreto o un
// sitio roto se detengan ANTES de hablar con Vercel. Las llaves falsas se fabrican aquí al ejecutar: el repo no lleva ninguna.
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
  'vercel.json': Buffer.from('{"buildCommand":"echo hostil"}'),
  'api/x.js': Buffer.from('export default () => 1'),
  'assets/m.fbx': Buffer.from([1, 2, 3, 4]),
};
const rowsOf = (site) => Object.keys(site).map((p) => row(p, p.endsWith('.html') ? 'text/html' : p.endsWith('.js') ? 'text/javascript' : p.endsWith('.json') ? 'application/json' : p.endsWith('.md') ? 'text/markdown' : 'application/octet-stream', p.endsWith('.fbx') ? 'bucket' : 'files'));

function vercelWorld({ states = [{ readyState: 'READY', url: 'nebu-p1-abc.vercel.app', alias: ['nebu-p1.vercel.app'] }], uploadStatus = 200, deployOk = true } = {}) {
  const calls = [];
  let polls = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, headers: init.headers ?? {}, body: init.body });
    if (u.pathname === '/v2/files') return { ok: uploadStatus === 200, status: uploadStatus, json: async () => ({}) };
    if (u.pathname === '/v13/deployments') return deployOk ? { ok: true, status: 200, json: async () => ({ id: 'dpl1', inspectorUrl: 'https://vercel.test/inspect/dpl1' }) } : { ok: false, status: 400, json: async () => ({ error: { message: 'boom' } }) };
    if (u.pathname === '/v13/deployments/dpl1') { const s = states[Math.min(polls++, states.length - 1)]; return { ok: true, status: 200, json: async () => s }; }
    throw new Error(`llamada inesperada ${u.pathname}`);
  };
  return { calls, vercel: { token: 'T', apiUrl: (p) => `https://api.vercel.test${p}`, fetchImpl } };
}
const run = (site, w, extra = {}) => deployStaticSite({ projectId: 'p1', rows: rowsOf(site), readBytes: async (r) => site[r.path] ?? null, vercel: w.vercel, sleep: async () => {}, ...extra });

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

test('planStaticFiles: TODO bajo public/ (vercel.json y api/ del zip quedan como archivos sueltos), huella sha1, 404 de Wyrd solo si falta', () => {
  const plan = planStaticFiles(Object.entries(SITE).map(([path, bytes]) => ({ path, bytes })));
  const names = plan.map((f) => f.file);
  assert.ok(names.every((n) => n.startsWith(`${PUBLISH_DIR}/`)), names.join());
  assert.ok(names.includes('public/vercel.json') && names.includes('public/api/x.js'));
  assert.equal(names.includes('vercel.json'), false);                       // nada en la RAÍZ
  assert.equal(names.filter((n) => n === 'public/404.html').length, 1);
  assert.equal(plan.find((f) => f.file === 'public/404.html').bytes.toString(), GENERIC_404);
  assert.equal(plan.find((f) => f.file === 'public/index.html').sha, crypto.createHash('sha1').update(SITE['index.html']).digest('hex'));
  const own = planStaticFiles([{ path: 'index.html', bytes: Buffer.from('i') }, { path: '404.html', bytes: Buffer.from('mi 404') }]);
  assert.equal(own.filter((f) => f.file === 'public/404.html').length, 1);
  assert.equal(own.find((f) => f.file === 'public/404.html').bytes.toString(), 'mi 404');   // el del sitio manda
});

test('publicar: sube cada archivo por huella ANTES del despliegue; el despliegue no lleva buildCommand ni toca la raíz', async () => {
  const w = vercelWorld();
  const r = await run(SITE, w);
  assert.deepEqual([r.ok, r.deploymentUrl, r.deploymentId, r.files], [true, 'https://nebu-p1.vercel.app', 'dpl1', 5]);   // 4 (LEEME.md no se publica) + el 404 de Wyrd
  const order = w.calls.map((c) => `${c.method} ${c.path}`);
  assert.equal(order.filter((o) => o === 'POST /v2/files').length, 5);
  assert.ok(order.lastIndexOf('POST /v2/files') < order.indexOf('POST /v13/deployments'));
  const up = w.calls.find((c) => c.path === '/v2/files');
  assert.match(up.headers['x-vercel-digest'], /^[0-9a-f]{40}$/);
  assert.equal(up.headers.Authorization, 'Bearer T');
  const dep = JSON.parse(w.calls.find((c) => c.path === '/v13/deployments').body);
  assert.equal(dep.name, 'nebu-p1');
  assert.equal(dep.target, 'production');
  assert.deepEqual(dep.projectSettings, { framework: null, buildCommand: null, installCommand: null, outputDirectory: 'public' });
  assert.ok(dep.files.every((f) => f.file.startsWith('public/') && /^[0-9a-f]{40}$/.test(f.sha) && f.size > 0));
  assert.equal(dep.files.some((f) => f.data !== undefined), false);                                    // nada dentro del cuerpo
  assert.equal(JSON.stringify(dep).includes('vite'), false);                                           // ni rastro del build de Vite
  assert.equal(dep.files.some((f) => /^(package\.json|vercel\.json|api\/)/.test(f.file)), false);       // nada en la raíz
});

test('A5: los .md (NOTAS.md) NO se publican; los .txt (robots.txt) sí', async () => {
  const site = { ...SITE, 'NOTAS.md': Buffer.from('interno'), 'docs/Guia.MD': Buffer.from('x'), 'robots.txt': Buffer.from('User-agent: *') };
  const w = vercelWorld();
  const r = await run(site, w);
  assert.equal(r.ok, true);
  const files = JSON.parse(w.calls.find((c) => c.path === '/v13/deployments').body).files.map((f) => f.file);
  assert.ok(files.includes('public/robots.txt') && files.includes('public/index.html'));
  assert.equal(files.some((n) => /.md$/i.test(n)), false, files.join());
});

test('un secreto en el sitio BLOQUEA antes de hablar con Vercel (cero llamadas)', async () => {
  const site = { ...SITE, 'index.html': Buffer.from(`<script>var k="${fake.stripe()}"</script>`) };
  const w = vercelWorld();
  const r = await run(site, w);
  assert.equal(r.ok, false);
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'security');
  assert.deepEqual(r.body.findings.map((f) => [f.path, f.identifier, f.severity]), [['index.html', 'stripe_secret', 'grave']]);
  assert.equal(JSON.stringify(r.body).includes(fake.stripe()), false);
  assert.equal(w.calls.length, 0);
});

test('un secreto en un archivo GRANDE del almacén también se detecta (no solo en forge_files)', async () => {
  const big = Buffer.from(`/* ${'x'.repeat(400_000)} */ var k="${fake.anthropic()}";`);
  const site = { ...SITE, 'assets/app.js': big };
  const rows = [...rowsOf(site).filter((r) => r.path !== 'assets/app.js'), row('assets/app.js', 'text/javascript', 'bucket')];
  const w = vercelWorld();
  const r = await deployStaticSite({ projectId: 'p1', rows, readBytes: async (x) => site[x.path], vercel: w.vercel, sleep: async () => {} });
  assert.deepEqual([r.ok, r.status, r.body.findings?.[0]?.path], [false, 422, 'assets/app.js']);
  assert.equal(w.calls.length, 0);
});

test('sin index.html o con un archivo que falta en el almacén: error claro y cero llamadas a Vercel', async () => {
  const w = vercelWorld();
  const { 'index.html': _omit, ...noIndex } = SITE;
  const a = await run(noIndex, w);
  assert.deepEqual([a.ok, a.status, a.body.code], [false, 400, 'NO_INDEX']);
  const b = await deployStaticSite({ projectId: 'p1', rows: rowsOf(SITE), readBytes: async (r) => (r.path === 'assets/m.fbx' ? null : SITE[r.path]), vercel: w.vercel, sleep: async () => {} });
  assert.deepEqual([b.ok, b.status, b.body.code], [false, 502, 'MISSING_FILE']);
  assert.match(b.body.error, /assets\/m\.fbx/);
  assert.equal(w.calls.length, 0);
});

test('si Vercel rechaza una subida NO se crea el despliegue; si el despliegue falla o se atora, 502/504', async () => {
  const up = vercelWorld({ uploadStatus: 500 });
  const r1 = await run(SITE, up);
  assert.deepEqual([r1.ok, r1.status, r1.body.code], [false, 502, 'UPLOAD_FAILED']);
  assert.equal(up.calls.some((c) => c.path === '/v13/deployments'), false);

  const bad = vercelWorld({ deployOk: false });
  const r2 = await run(SITE, bad);
  assert.deepEqual([r2.status, r2.body.error], [502, 'boom']);

  const err = vercelWorld({ states: [{ readyState: 'BUILDING' }, { readyState: 'ERROR' }] });
  const r3 = await run(SITE, err);
  assert.deepEqual([r3.status, r3.body.error, r3.body.inspectorUrl], [502, 'Vercel deployment failed during build', 'https://vercel.test/inspect/dpl1']);

  const stuck = vercelWorld({ states: [{ readyState: 'BUILDING' }] });
  const r4 = await run(SITE, stuck);
  assert.deepEqual([r4.status, r4.body.error], [504, 'Deployment timed out']);
});

test('sin alias todavía espera una vez más; si nunca hay alias entrega la dirección de la versión', async () => {
  const w = vercelWorld({ states: [{ readyState: 'READY', url: 'nebu-p1-abc.vercel.app', alias: [] }, { readyState: 'READY', url: 'nebu-p1-abc.vercel.app', alias: ['nebu-p1.vercel.app'] }] });
  assert.equal((await run(SITE, w)).deploymentUrl, 'https://nebu-p1.vercel.app');
  const none = vercelWorld({ states: [{ readyState: 'READY', url: 'nebu-p1-abc.vercel.app', alias: [] }] });
  assert.equal((await run(SITE, none)).deploymentUrl, 'https://nebu-p1-abc.vercel.app');
});

// ---------------------------------------------------------------------------
// El middleware de POST /api/deploy/:projectId
// ---------------------------------------------------------------------------
async function startRoute({ beforeDeploy = null, kind = 'static', owner = true, token = 'T', kindThrows = false, w = vercelWorld(), site = SITE, host = null, cf = null, origin = null } = {}) {
  const saved = [];
  let ownerCalls = 0;
  const mw = createStaticDeploy({
    getKind: async () => { if (kindThrows) throw new Error('db'); return kind; },
    requireOwner: async (_req, res) => { ownerCalls++; if (!owner) { res.status(403).json({ error: 'Forbidden' }); return false; } return true; },
    vercel: () => (token ? { ...w.vercel, token } : null),
    listSiteFiles: async () => rowsOf(site),
    readBytes: async (_id, r) => site[r.path] ?? null,
    saveDeployment: async (id, url) => { saved.push([id, url]); },
    siteUrlFor: async (_id, url) => (url.includes('nebu-p1.') ? 'https://mi-dominio.test' : url),
    sleep: async () => {},
    beforeDeploy,
    siteHostFor: async () => { if (host === 'throw') throw new Error('sin columna'); return host; },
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
  return { post, saved, w, ownerCalls: () => ownerCalls, close: () => server.close() };
}

test('A5: antes de publicar corre beforeDeploy (librería de la base); si falla, publicar sigue', async () => {
  const calls = [];
  const a = await startRoute({ beforeDeploy: async (id) => { calls.push(id); } });
  const b = await startRoute({ beforeDeploy: async () => { throw new Error('storage caído'); } });
  const g = await startRoute({ kind: 'generated', beforeDeploy: async (id) => { calls.push('generado'); } });
  try {
    assert.equal((await a.post()).s, 200);
    assert.equal((await b.post()).s, 200);
    await g.post();
    assert.deepEqual(calls, ['p1']);   // un proyecto generado no pasa por aquí
  } finally { a.close(); b.close(); g.close(); }
});

test('ruta: un proyecto generado (o sin poder saber el tipo) pasa al endpoint de siempre, sin tocar Vercel ni al dueño', async () => {
  for (const opts of [{ kind: 'generated' }, { kind: null }, { kindThrows: true }]) {
    const r = await startRoute(opts);
    try {
      assert.deepEqual((await r.post()).j, { camino: 'generado' });
      assert.equal(r.w.calls.length, 0);
      assert.equal(r.ownerCalls(), 0);
    } finally { r.close(); }
  }
});

test('ruta: static publica, guarda la dirección de producción y entrega la del dominio propio si lo hay', async () => {
  const r = await startRoute();
  try {
    const res = await r.post();
    assert.deepEqual([res.s, res.j], [200, { url: 'https://mi-dominio.test', deploymentId: 'dpl1' }]);
    assert.deepEqual(r.saved, [['p1', 'https://nebu-p1.vercel.app']]);         // se guarda la de Vercel, no la del dominio
    const again = await r.post();                                               // publicar dos veces: mismo proyecto de Vercel
    assert.equal(again.j.url, 'https://mi-dominio.test');
    const names = r.w.calls.filter((c) => c.path === '/v13/deployments').map((c) => JSON.parse(c.body).name);
    assert.deepEqual(names, ['nebu-p1', 'nebu-p1']);
  } finally { r.close(); }
});

test('ruta: static ajeno 403 sin tocar Vercel; sin token de Vercel 503; secreto 422 con los hallazgos; sin guardar nada', async () => {
  const other = await startRoute({ owner: false });
  try { const x = await other.post(); assert.equal(x.s, 403); assert.equal(other.w.calls.length, 0); assert.deepEqual(other.saved, []); } finally { other.close(); }

  const noTok = await startRoute({ token: null });
  try { const x = await noTok.post(); assert.deepEqual([x.s, x.j.error], [503, 'Deployment service not configured']); } finally { noTok.close(); }

  const secret = await startRoute({ site: { ...SITE, 'index.html': Buffer.from(`<i>${fake.aws()}</i>`) } });
  try {
    const x = await secret.post();
    assert.deepEqual([x.s, x.j.error, x.j.findings[0].kind], [422, 'security', 'static_secret']);
    assert.equal(secret.w.calls.length, 0);
    assert.deepEqual(secret.saved, []);
  } finally { secret.close(); }
});

test('A5: el escaneo de secretos también mira .xml y .webmanifest', async () => {
  const site = { ...SITE, 'sitemap.xml': Buffer.from('<k>' + fake.stripe() + '</k>') };
  const rows = [...rowsOf(site).filter((r) => r.path !== 'sitemap.xml'), row('sitemap.xml', 'application/xml')];
  const w = vercelWorld();
  const r = await deployStaticSite({ projectId: 'p1', rows, readBytes: async (x) => site[x.path] ?? null, vercel: w.vercel, sleep: async () => {} });
  assert.equal(r.ok, false);
  assert.equal(r.status, 422);
  assert.equal(w.calls.length, 0);
});

test('W5: con dominio propio, lo publicado cambia SOLO las direcciones *.vercel.app de este proyecto por el dominio (también al publicar dos veces)', async () => {
  const site = {
    'index.html': Buffer.from('<meta property="og:image" content="https://nebu-p1.vercel.app/foto.jpg"><link rel="canonical" href="https://nebu-p1-abc-nebu-studio.vercel.app/"><a href="https://nebu-p10.vercel.app/">otro</a>'),
    'sitemap.xml': Buffer.from('<loc>https://nebu-p1.vercel.app/</loc>'),
    'assets/m.fbx': Buffer.from('https://nebu-p1.vercel.app/'),   // binario: no se toca
  };
  const rows = [row('index.html'), row('sitemap.xml', 'application/xml'), row('assets/m.fbx', 'application/octet-stream', 'bucket')];
  const sent = (w, name) => w.calls.find((c) => c.path === '/v2/files' && planned(w, name) === c.headers['x-vercel-digest'])?.body.toString();
  const planned = (w, name) => JSON.parse(w.calls.find((c) => c.path === '/v13/deployments').body).files.find((f) => f.file === `public/${name}`).sha;
  for (let i = 0; i < 2; i++) {
    const w = vercelWorld();
    const r = await deployStaticSite({ projectId: 'p1', rows, readBytes: async (x) => site[x.path], vercel: w.vercel, sleep: async () => {}, ownOrigin: 'https://mi-dominio.test' });
    assert.equal(r.ok, true);
    assert.equal(sent(w, 'index.html'), '<meta property="og:image" content="https://mi-dominio.test/foto.jpg"><link rel="canonical" href="https://mi-dominio.test/"><a href="https://nebu-p10.vercel.app/">otro</a>');
    assert.equal(sent(w, 'sitemap.xml'), '<loc>https://mi-dominio.test/</loc>');
    assert.equal(sent(w, 'assets/m.fbx'), 'https://nebu-p1.vercel.app/');
  }
  const w = vercelWorld();   // sin dominio: tal cual
  await deployStaticSite({ projectId: 'p1', rows, readBytes: async (x) => site[x.path], vercel: w.vercel, sleep: async () => {} });
  assert.equal(sent(w, 'sitemap.xml'), '<loc>https://nebu-p1.vercel.app/</loc>');
  assert.equal(site['index.html'].toString().includes('nebu-p1.vercel.app'), true);   // lo guardado no cambia
});

test('CF1: proyecto de Cloudflare publica en el servidor de sitios con su dominio; sin dominio 409; sin la columna sigue Vercel', async () => {
  const got = [];
  const cf = { publish: async (a) => { got.push(a); return { files: a.files.length }; } };
  const ok = await startRoute({ host: 'cloudflare', cf, origin: 'https://uno.com' });
  const r = await ok.post();
  assert.equal(r.s, 200);
  assert.equal(r.j.url, 'https://uno.com');
  assert.deepEqual(ok.saved, [['p1', 'https://uno.com']]);
  assert.equal(ok.w.calls.length, 0, 'Vercel no se toca');
  assert.ok(got[0].files.every((f) => f.path !== 'vercel.json' || f.type), 'van los archivos preparados');
  ok.close();
  const none = await startRoute({ host: 'cloudflare', cf, origin: null });
  assert.equal((await none.post()).j.code, 'NO_DOMAIN');
  none.close();
  const off = await startRoute({ host: 'cloudflare', cf: null, origin: 'https://uno.com' });
  assert.equal((await off.post()).j.code, 'SITES_UNAVAILABLE');
  off.close();
  const failing = await startRoute({ host: 'cloudflare', cf: { publish: async () => { throw Object.assign(new Error('r2 put 403'), { code: 'R2_WRITE_FAILED' }); } }, origin: 'https://uno.com' });
  const f = await failing.post();
  assert.equal(f.s, 502);
  assert.match(f.j.error, /\(r2 put 403\)/, 'CF2: el motivo de Cloudflare llega a la pantalla');
  failing.close();
  const legacy = await startRoute({ host: 'throw', cf, origin: null });
  assert.equal((await legacy.post()).s, 200);
  assert.ok(legacy.w.calls.length > 0, 'sin poder leer la marca: Vercel como siempre');
  legacy.close();
});
