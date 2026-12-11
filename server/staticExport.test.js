import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import JSZip from 'jszip';
import { registerStaticExport, stripDbTags, connectionsMd, EXPORT_MAX_BYTES } from './staticExport.js';
import { registerStaticReplace } from './staticReplace.js';
import { injectDbTags } from './staticDb.js';

// WN7: descargar el sitio actual. Mismo repositorio en memoria que Reemplazar diseño, para probar la ida y vuelta con el análisis real.
const PHOTO = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const PAGE = '<!doctype html><html><head><title>Tienda</title></head><body><script src="js/app.js"></script></body></html>';
const APP = "wyrdDb.from('productos').select('*'); wyrdAi.call('asesor', {}); wyrdAuth.signIn(); wyrdPay.start({});\nfetch('/api/public/form/p1');";

function world({ owner = 'u1', kind = 'static', bigPhoto = false } = {}) {
  const s = {
    project: { id: 'p1', user_id: owner, kind },
    text: new Map([
      ['index.html', injectDbTags(PAGE, 'index.html').html],
      ['sub/a.html', injectDbTags(PAGE, 'sub/a.html').html],
      ['js/app.js', APP],
      ['NOTAS.md', '## Notas de Wyrd\n- nota'],
      ['wyrd/config.js', 'window.WYRD_DB = {"url":"https://x.supabase.co","key":"anon"};\n'],
      ['wyrd/db.js', '/* helper */'],
    ]),
    bin: new Map([['img/foto.png', PHOTO], ['vendor/supabase.js', Buffer.from('/* umd */')]]),
    rows: new Map(), zones: new Map(),
  };
  for (const [p, t] of s.text) s.rows.set(p, { path: p, size_bytes: t.length, content_type: 'text/plain', stored_in: 'files' });
  for (const [p, b] of s.bin) s.rows.set(p, { path: p, size_bytes: bigPhoto && p === 'img/foto.png' ? EXPORT_MAX_BYTES + 1 : b.length, content_type: 'image/png', stored_in: 'bucket' });
  const zk = (z, id) => `${z}/${id}`;
  const repo = {
    async getProject(id) { return id === 'p1' ? s.project : null; },
    async listSiteFilesFull() { return [...s.rows.values()]; },
    async listSiteFiles() { return [...s.rows.values()]; },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.text.has(p)).map((p) => [p, s.text.get(p)])); },
    async readBinary(_p, path) { return s.bin.get(path) ?? null; },
    async getZone(z, id) { return s.zones.get(zk(z, id))?.manifest ?? null; },
    async putZoneManifest(z, id, m) { const e = s.zones.get(zk(z, id)) ?? { files: new Map() }; e.manifest = JSON.parse(JSON.stringify(m)); s.zones.set(zk(z, id), e); },
    async putZoneFile(z, id, path, buf) { const e = s.zones.get(zk(z, id)) ?? { files: new Map() }; e.files.set(path, Buffer.from(buf)); s.zones.set(zk(z, id), e); },
    async readZoneFile(z, id, path) { return s.zones.get(zk(z, id))?.files.get(path) ?? null; },
    async removeZoneFile(z, id, path) { s.zones.get(zk(z, id))?.files.delete(path); },
    async clearZone(z, id) { s.zones.delete(zk(z, id)); },
  };
  return { s, repo };
}

const STATE = {
  db: { schema: [{ name: 'productos', access: 'catalog', columns: [{ name: 'nombre', type: 'text', required: true }, { name: 'precio', type: 'numeric', required: false }] }], accountsOn: true },
  ai: [{ name: 'asesor', kind: 'text', enabled: true }],
  services: { googleOn: true, googleEmail: 'secreto@ejemplo.com', dest: 'otro@ejemplo.com', sheets: { forms: true, bookings: false }, folder: false },
};

async function start(opts = {}) {
  const w = world(opts);
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  const requireOwner = async (req, res, id) => {
    if (id !== 'p1') { res.status(404).json({ error: 'Project not found' }); return false; }
    if (req.userId !== w.s.project.user_id) { res.status(403).json({ error: 'Forbidden' }); return false; }
    return true;
  };
  registerStaticExport(app, { repo: () => w.repo, requireOwner, state: async () => STATE, now: () => new Date('2026-11-30T12:00:00Z') });
  registerStaticReplace(app, { repo: () => w.repo, requireOwner, enabled: () => true, keptInfo: async () => ({}), log: () => {} });
  const server = http.createServer(app).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const get = (path, user) => fetch(base + path, { headers: user ? { 'x-user': user } : {} });
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
  return { w, get, post, close: () => server.close() };
}

test('stripDbTags quita las 3 etiquetas de Wyrd y deja el resto del .html igual', () => {
  assert.equal(stripDbTags(injectDbTags(PAGE, 'sub/a.html').html), PAGE);
  assert.equal(stripDbTags(PAGE), PAGE);
});

test('E1+E2: el ZIP trae fotos, NOTAS.md y CONEXIONES.md; sin wyrd/, sin vendor/supabase.js y sin etiquetas', async () => {
  const t = await start();
  try {
    const res = await t.get('/api/projects/p1/static-export');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/zip');
    const zip = await JSZip.loadAsync(Buffer.from(await res.arrayBuffer()));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
    assert.deepEqual(names, ['CONEXIONES.md', 'NOTAS.md', 'img/foto.png', 'index.html', 'js/app.js', 'sub/a.html']);
    assert.deepEqual(await zip.file('img/foto.png').async('nodebuffer'), PHOTO);
    assert.equal(await zip.file('index.html').async('string'), PAGE);
    assert.equal(await zip.file('sub/a.html').async('string'), PAGE);
    assert.equal(await zip.file('js/app.js').async('string'), APP);
  } finally { t.close(); }
});

test('E3: CONEXIONES.md con tablas, columnas, modo, IA, cuentas, Google y archivos; sin correos', () => {
  const md = connectionsMd({ texts: new Map([['js/app.js', APP], ['index.html', PAGE]]), ...STATE, date: '2026-11-30' });
  assert.match(md, /### `productos`/);
  assert.match(md, /Modo: catálogo/);
  assert.match(md, /nombre \(text, obligatoria\), precio \(numeric\)/);
  assert.match(md, /Se usa en: `js\/app\.js`/);
  assert.match(md, /`asesor` — tipo: texto — se usa en: `js\/app\.js`/);
  assert.match(md, /## Cuentas de usuarios\nEncendidas\./);
  assert.match(md, /`wyrdAuth` aparece en: `js\/app\.js`/);
  assert.match(md, /formularios a tu Google: `js\/app\.js`/);
  assert.match(md, /`wyrdPay` aparece en: `js\/app\.js`/);
  assert.doesNotMatch(md, /@/);
  const none = connectionsMd({ texts: new Map(), db: null, ai: [], services: undefined, date: '2026-11-30' });
  assert.match(none, /no tiene base de datos/);
  assert.match(none, /no usa cobro con tarjeta/);
  assert.match(none, /No se pudo leer el estado de Google/);
});

test('E4: ida y vuelta — el ZIP exportado, subido a Reemplazar diseño, no pierde ninguna conexión', async () => {
  const t = await start();
  try {
    const zip = await JSZip.loadAsync(Buffer.from(await (await t.get('/api/projects/p1/static-export')).arrayBuffer()));
    const rr = '/api/projects/p1/static-replace';
    await t.post(`${rr}/start`);
    for (const name of Object.keys(zip.files).filter((n) => !zip.files[n].dir)) {
      const up = await t.post(`${rr}/files`, { path: name, data: await zip.file(name).async('base64') });
      assert.ok(!up.error, `${name}: ${up.error}`);
    }
    const report = await t.post(`${rr}/analyze`);
    assert.deepEqual(report.lost, []);
    assert.deepEqual(report.pages.removed, []);
  } finally { t.close(); }
});

test('E5: otra persona no puede descargar ni ver la lista', async () => {
  const t = await start();
  try {
    assert.equal((await t.get('/api/projects/p1/static-export', 'u2')).status, 403);
    assert.equal((await t.get('/api/projects/p1/static-export/files', 'u2')).status, 403);
  } finally { t.close(); }
});

test('lista para el panel Código: sin archivos de Wyrd, con CONEXIONES.md', async () => {
  const t = await start();
  try {
    const body = await (await t.get('/api/projects/p1/static-export/files')).json();
    assert.deepEqual(body.files.map((f) => f.path), ['img/foto.png', 'index.html', 'js/app.js', 'NOTAS.md', 'sub/a.html', 'CONEXIONES.md']);
    assert.match(body.connections, /productos/);
  } finally { t.close(); }
});

test('más de 80 MB → 413 sin leer el almacén; generado → 409', async () => {
  const big = await start({ bigPhoto: true });
  try { assert.equal((await big.get('/api/projects/p1/static-export')).status, 413); } finally { big.close(); }
  const gen = await start({ kind: 'generated' });
  try { assert.equal((await gen.get('/api/projects/p1/static-export')).status, 409); } finally { gen.close(); }
});
