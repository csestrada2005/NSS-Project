import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import sharp from 'sharp';
import { fakeDb } from './fakeDb.js';
import { psiIssues, mergeIssues, sitePath, isPhotoAudit, PERF_FIX_REQUEST, SCENE3D_FIX_REQUEST, has3d } from '../src/utils/perfAudit.js';
import { perfFixText, shrinkPhoto, registerStaticPerf, readAuditIssues, readPerfIgnored, SCENE3D_FIX_TEXT } from './staticPerf.js';

// B9b: lo que Google marcó se reparte entre el chat, Wyrd (fotos) y «es del servidor»; las fotos se comprimen solo si Google las nombró,
// el original se guarda antes de tocar la del sitio y se puede devolver.
const P = '11111111-2222-3333-4444-555555555555';
const BASE = 'https://juul.mx';

const PSI = { lighthouseResult: {
  categories: {
    performance: { auditRefs: [{ id: 'largest-contentful-paint', group: 'metrics' }, { id: 'render-blocking-insight' }, { id: 'image-delivery-insight' }, { id: 'server-response-time' }, { id: 'unused-javascript' }] },
    accessibility: { auditRefs: [{ id: 'button-name' }, { id: 'color-contrast' }] },
    'best-practices': { auditRefs: [{ id: 'errors-in-console' }] },
    seo: { auditRefs: [{ id: 'meta-description' }] },
  },
  audits: {
    'largest-contentful-paint': { score: 0.1, scoreDisplayMode: 'numeric', title: 'LCP' },
    'render-blocking-insight': { score: 0, scoreDisplayMode: 'metricSavings', title: 'Solicitudes que bloquean', displayValue: 'Ahorro de 900 ms',
      details: { type: 'list', items: [{ type: 'table', items: [{ url: `${BASE}/js/three.min.js`, wastedMs: 900 }] }] } },
    'image-delivery-insight': { score: 0.5, scoreDisplayMode: 'metricSavings', title: 'Mejora la entrega de imágenes',
      details: { type: 'table', items: [{ url: `${BASE}/img/hero.jpg`, wastedBytes: 812345.6 }, { url: 'https://cdn.otro.com/x.png', wastedBytes: 9000 }] } },
    'server-response-time': { score: 0, scoreDisplayMode: 'numeric', title: 'El servidor tarda' },
    'unused-javascript': { score: 0.95, scoreDisplayMode: 'metricSavings', title: 'JS sin usar' },
    'button-name': { score: 0, scoreDisplayMode: 'binary', title: 'Los botones no tienen nombre', details: { type: 'table', items: [{ node: { type: 'node', selector: 'button.menu', snippet: '<button class="menu">' } }] } },
    'color-contrast': { score: 1, scoreDisplayMode: 'binary', title: 'Contraste' },
    'errors-in-console': { score: null, scoreDisplayMode: 'informative', title: 'Errores' },
    'meta-description': { score: 0, scoreDisplayMode: 'binary', title: 'Sin descripción' },
  },
} };

test('psiIssues: solo lo que no pasó, sin métricas, informativos ni SEO; con direcciones y elementos', () => {
  const got = psiIssues(PSI);
  assert.deepEqual(got.map((i) => i.id), ['render-blocking-insight', 'image-delivery-insight', 'server-response-time', 'button-name']);
  assert.deepEqual(got[0].items, [{ url: `${BASE}/js/three.min.js` }]);
  assert.deepEqual(got[1].items[0], { url: `${BASE}/img/hero.jpg`, wasted: 812346 });
  assert.equal(got[3].items[0].selector, 'button.menu');
  assert.deepEqual(psiIssues({}), []);
  assert.ok(isPhotoAudit('image-delivery-insight') && !isPhotoAudit('offscreen-images'));
  assert.ok(PERF_FIX_REQUEST.test('Arreglo de lo auditado: x') && PERF_FIX_REQUEST.test('Audit fix: x') && !PERF_FIX_REQUEST.test('arregla lo auditado'));
});

test('mergeIssues y sitePath: celular + computadora sin repetidos; otro dominio no es del sitio', () => {
  const a = [{ id: 'x', cat: 'performance', title: 'X', display: null, items: [{ url: `${BASE}/a.js` }] }];
  const b = [{ id: 'x', cat: 'performance', title: 'X', display: null, items: [{ url: `${BASE}/a.js` }, { url: `${BASE}/b.js` }] }, { id: 'y', cat: 'accessibility', title: 'Y', display: null, items: [] }];
  const m = mergeIssues(a, b);
  assert.deepEqual(m.map((i) => [i.id, i.items.length]), [['x', 2], ['y', 0]]);
  assert.equal(a[0].items.length, 1);   // no cambia lo de entrada
  assert.equal(sitePath(`${BASE}/img/mi%20foto.jpg`, BASE), 'img/mi foto.jpg');
  assert.equal(sitePath(`${BASE}/`, BASE), 'index.html');
  assert.equal(sitePath('https://cdn.otro.com/x.png', BASE), null);
});

test('perfFixText: la IA no ve fotos ni servidor; lleva la regla de no quitar funciones; sin nada → vacío', () => {
  const text = perfFixText(psiIssues(PSI), BASE);
  assert.match(text, /js\/three\.min\.js/);
  assert.match(text, /button\.menu/);
  assert.match(text, /NEVER remove, disable or simplify a feature/);
  assert.doesNotMatch(text, /hero\.jpg|image-delivery|server-response-time/);
  assert.equal(perfFixText(psiIssues(PSI).filter((i) => i.id === 'server-response-time' || isPhotoAudit(i.id)), BASE), '');
});

const noisy = async (fmt) => {
  const raw = Buffer.alloc(1200 * 800 * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919) % 251;
  return sharp(raw, { raw: { width: 1200, height: 800, channels: 3 } })[fmt](fmt === 'jpeg' ? { quality: 100 } : {}).toBuffer();
};

test('shrinkPhoto: mismo formato y más ligera; si ya no baja 10 % o no es JPG/PNG/WebP → null', async () => {
  const big = await noisy('jpeg');
  const small = await shrinkPhoto(big, 'image/jpeg');
  assert.ok(small && small.length < big.length * 0.9);
  assert.equal((await sharp(small).metadata()).format, 'jpeg');
  assert.equal(await shrinkPhoto(small, 'image/jpeg').then((x) => x === null || x.length < small.length), true);
  assert.equal(await shrinkPhoto(big, 'image/gif'), null);
});

function world({ issues = psiIssues(PSI), busy = new Set() } = {}) {
  const db = fakeDb({ forge_projects: [{ id: P, perf_ignored: [] }], forge_lighthouse: [{ project_id: P, strategy: 'mobile', status: 'done', url: BASE, issues }, { project_id: P, strategy: 'desktop', status: 'failed', url: BASE, issues: [{ id: 'viejo', cat: 'performance', title: 'Viejo', display: null, items: [] }] }] });
  const live = new Map();   // ruta → Buffer (almacén del sitio)
  const zone = new Map();   // ruta → Buffer (photo-originals)
  let manifest = null;
  const rows = [];
  const sizes = [];
  const r = {
    getProject: async (id) => (id === P ? { id: P, user_id: 'owner', kind: 'static' } : null),
    listSiteFilesFull: async () => rows,
    readBinary: async (_p, path) => live.get(path) ?? null,
    removeBinary: async (_p, paths) => paths.forEach((x) => live.delete(x)),
    putBinary: async (_p, path, buf) => { if (live.has(path)) throw new Error('ya existe'); live.set(path, buf); },
    setSizes: async (_p, list) => sizes.push(...list),
    getZone: async () => manifest,
    putZoneFile: async (_z, _p, path, buf) => zone.set(path, buf),
    putZoneManifest: async (_z, _p, m) => { manifest = JSON.parse(JSON.stringify(m)); },
    readZoneFile: async (_z, _p, path) => zone.get(path) ?? null,
    clearZone: async () => { zone.clear(); manifest = null; },
  };
  const app = express();
  app.use((req, _res, next) => { req.userId = req.get('x-user'); next(); });
  const requireOwner = async (req, res) => { if (req.userId === 'owner') return true; res.status(403).json({ error: 'Forbidden' }); return false; };
  registerStaticPerf(app, { repo: () => r, db, requireOwner, busy, log: () => {} });
  const server = http.createServer(app).listen(0);
  const call = (method, path, user = 'owner') => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path: `/api/projects/${P}/${path}`, headers: { 'x-user': user } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, j: b ? JSON.parse(b) : null }));
    });
    req.on('error', reject); req.end();
  });
  return { db, live, zone, rows, sizes, call, getManifest: () => manifest, close: () => server.close() };
}

test('fotos: solo las que Google nombró y son del sitio; el original se guarda y vuelve igual; una vez guardado no se pisa', async () => {
  const w = world();
  try {
    const hero = await noisy('jpeg');
    const other = await noisy('jpeg');
    w.live.set('img/hero.jpg', hero); w.live.set('img/otra.jpg', other);
    w.rows.push({ path: 'img/hero.jpg', size_bytes: hero.length, content_type: 'image/jpeg', stored_in: 'bucket' }, { path: 'img/otra.jpg', size_bytes: other.length, content_type: 'image/jpeg', stored_in: 'bucket' });

    assert.equal((await w.call('POST', 'photos/compress', 'intruso')).s, 403);
    const c = await w.call('POST', 'photos/compress');
    assert.equal(c.s, 200);
    assert.deepEqual([c.j.named, c.j.compressed, c.j.outside, c.j.originals], [2, 1, 1, 1]);
    assert.ok(w.live.get('img/hero.jpg').length < hero.length);
    assert.ok(w.live.get('img/otra.jpg').equals(other));                 // Google no la nombró: no se toca
    assert.ok(w.zone.get('img/hero.jpg').equals(hero));
    assert.deepEqual(w.sizes.map((s) => s.path), ['img/hero.jpg']);
    assert.equal((await w.call('GET', 'photos')).j.originals, 1);

    await w.call('POST', 'photos/compress');                              // la segunda vez el original guardado sigue siendo el primero
    assert.ok(w.zone.get('img/hero.jpg').equals(hero));

    const back = await w.call('POST', 'photos/restore');
    assert.deepEqual([back.s, back.j.restored], [200, 1]);
    assert.ok(w.live.get('img/hero.jpg').equals(hero));
    assert.equal(w.getManifest(), null);
    assert.equal((await w.call('POST', 'photos/restore')).s, 404);
  } finally { w.close(); }
});

test('fotos: con un retoque en curso → 409; sin avisos de fotos no se toca nada; readAuditIssues junta los dos tipos', async () => {
  const busy = new Set([P]);
  const w = world({ busy });
  try { assert.equal((await w.call('POST', 'photos/compress')).s, 409); } finally { w.close(); }
  const none = world({ issues: psiIssues(PSI).filter((i) => !isPhotoAudit(i.id)) });
  try {
    const j = (await none.call('POST', 'photos/compress')).j;
    assert.deepEqual([j.named, j.compressed], [0, 0]);
    const a = await readAuditIssues(none.db, P);
    assert.equal(a.url, BASE);
    assert.equal(a.issues.length, 3);   // lo de computadora (falló su última medición) no cuenta
    assert.ok(!a.issues.some((i) => i.id === 'viejo'));
  } finally { none.close(); }
});

test('B9d: detecta 3D (three.js, WebGL directo, Babylon, A-Frame) y la receta trae solo las dos técnicas y lo prohibido', () => {
  assert.ok(has3d(new Map([['index.html', "renderer = new THREE.WebGLRenderer({ canvas })"]])));
  assert.ok(has3d(new Map([['app.js', "const gl = c.getContext('webgl2')"]])));
  assert.ok(has3d({ 'a.js': 'new BABYLON.Engine(canvas)' }) && has3d({ 'i.html': '<a-scene></a-scene>' }));
  assert.ok(!has3d(new Map([['index.html', '<canvas id="chart"></canvas><script>c.getContext("2d")</script>']])));
  assert.ok(SCENE3D_FIX_REQUEST.test('Aligerar el 3D: x') && SCENE3D_FIX_REQUEST.test('Lighter 3D: x') && !SCENE3D_FIX_REQUEST.test('aligera el 3d'));
  assert.match(SCENE3D_FIX_TEXT, /Start after the page shows/);
  assert.match(SCENE3D_FIX_TEXT, /Pause while it cannot be seen/);
  assert.match(SCENE3D_FIX_TEXT, /no lower resolution or pixel ratio/);
  assert.match(SCENE3D_FIX_TEXT, /no simpler or smaller model/);
  assert.match(SCENE3D_FIX_TEXT, /loading bars, gates/);   // el reloj de la animación sigue: la barra de carga de Juul no se congela
});

test('PI1: splitPerfIgnored esconde lo ignorado y lo devuelve si Google nombra algo nuevo; withPerfIgnored reemplaza el mismo punto', async () => {
  const { splitPerfIgnored, withPerfIgnored, perfIgnoreEntry } = await import('../src/utils/perfAudit.js');
  const a = { id: 'a', cat: 'performance', title: 'A', display: null, items: [{ url: 'https://x.mx/s.css' }] };
  const e = perfIgnoreEntry(a, ' Se queda. ', new Date(0));
  assert.deepEqual(e, { id: 'a', title: 'A', items: ['https://x.mx/s.css'], reason: 'Se queda.', by: 'ai', at: new Date(0).toISOString() });
  assert.equal(perfIgnoreEntry(a, '  '), null);
  assert.deepEqual(splitPerfIgnored([a], [e]).hidden.map((i) => i.id), ['a']);
  const more = { ...a, items: [...a.items, { url: 'https://x.mx/otro.js' }] };
  assert.deepEqual(splitPerfIgnored([more], [e]).active.map((i) => i.id), ['a']);   // algo nuevo → vuelve
  assert.deepEqual(splitPerfIgnored([a], null).active.length, 1);
  assert.deepEqual(withPerfIgnored([e, { id: 'b' }], [{ ...e, reason: 'otra' }]).map((x) => [x.id, x.reason]), [['b', undefined], ['a', 'otra']]);
});

test('PI2: si ninguna foto nombrada baja más, Wyrd las deja como ignoradas (by wyrd) y la vez siguiente no hay nada que comprimir', async () => {
  const w = world();
  try {
    const hero = await shrinkPhoto(await noisy('jpeg'), 'image/jpeg');   // ya aligerada: no baja otro 10 %
    w.live.set('img/hero.jpg', hero);
    w.rows.push({ path: 'img/hero.jpg', size_bytes: hero.length, content_type: 'image/jpeg', stored_in: 'bucket' });
    const c = await w.call('POST', 'photos/compress');
    assert.deepEqual([c.s, c.j.compressed, c.j.ignored > 0], [200, 0, true]);
    const saved = await readPerfIgnored(w.db, P);
    assert.ok(saved.length > 0 && saved.every((e) => e.by === 'wyrd' && isPhotoAudit(e.id) && /aligerar/.test(e.reason)));
    const again = await w.call('POST', 'photos/compress');
    assert.deepEqual([again.j.named, again.j.ignored], [0, 0]);
  } finally { w.close(); }
});
