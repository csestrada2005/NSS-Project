import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { DB_CONFIG_PATH, DB_HELPER_JS, DB_HELPER_PATH, DB_VENDOR_PATH, configJs, dbTags, injectDbTags, readSupabaseUmd, registerStaticDb } from './staticDb.js';
import { scanSecrets } from './staticPublish.js';

// D1 (2026-11-13): inyección de etiquetas (pura) y el endpoint con un repositorio EN MEMORIA y un runEnsure falso.
const jwt = (role) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ role, ref: 'abcdefghijklmnopqrst' })).toString('base64url')}.firmafirmafirma`;
const ANON = jwt('anon');
const SERVICE = jwt('service_role');
const URL_DB = 'https://abcdefghijklmnopqrst.supabase.co';

test('etiquetas: una sola vez, justo antes de </head> y en el orden librería → config → ayudante', () => {
  const html = '<!doctype html><html><head><title>x</title></head><body>hola</body></html>';
  const out = injectDbTags(html, 'index.html');
  assert.equal(out.changed, true);
  const tags = ['vendor/supabase.js', 'wyrd/config.js', 'wyrd/db.js'].map((f) => `<script src="${f}" data-wyrd-db></script>`);
  assert.ok(out.html.includes(`${tags.join('\n')}\n</head>`));
  assert.ok(out.html.indexOf(tags[0]) < out.html.indexOf(tags[1]) && out.html.indexOf(tags[1]) < out.html.indexOf(tags[2]));
  assert.equal((out.html.match(/data-wyrd-db/g) ?? []).length, 3);
  const again = injectDbTags(out.html, 'index.html');
  assert.equal(again.changed, false);
  assert.equal(again.html, out.html);
});

test('etiquetas: rutas relativas según la carpeta del .html', () => {
  assert.match(dbTags('a.html'), /src="vendor\/supabase\.js"/);
  assert.match(dbTags('about/index.html'), /src="\.\.\/vendor\/supabase\.js"/);
  assert.match(dbTags('a/b/c.html'), /src="\.\.\/\.\.\/wyrd\/db\.js"/);
});

test('etiquetas: sin </head> va tras <head>, sin head tras <html>, sin nada al principio', () => {
  assert.match(injectDbTags('<html><head lang="es"><title>x</title><body>', 'i.html').html, /^<html><head lang="es">\n<script src="vendor/);
  assert.match(injectDbTags('<!doctype html><html lang="es"><body>x</body></html>', 'i.html').html, /<html lang="es">\n<script src="vendor/);
  assert.match(injectDbTags('<p>suelto</p>', 'i.html').html, /^<script src="vendor\/supabase\.js" data-wyrd-db><\/script>/);
  assert.match(injectDbTags('<HTML><HEAD></HEAD><BODY></BODY></HTML>', 'i.html').html, /\n<\/HEAD>/);
});

test('config.js lleva la llave pública y JAMÁS la de servicio (falla si alguien la pasa)', () => {
  const js = configJs({ url: URL_DB, key: ANON });
  assert.ok(js.includes(ANON) && js.includes(URL_DB));
  assert.doesNotMatch(js, /service/);
  assert.throws(() => configJs({ url: URL_DB, key: SERVICE }), /llave pública/);
  assert.throws(() => configJs({ url: URL_DB, key: 'no-es-un-jwt' }), /llave pública/);
  assert.throws(() => configJs({ url: 'http://inseguro.test', key: ANON }), /https/);
  assert.throws(() => configJs({ url: 'basura', key: ANON }), /dirección/);
});

test('ayudante: usa memoria si localStorage no está y solo crea wyrdDb', () => {
  const run = (win) => { new Function('window', DB_HELPER_JS)(win); return win; };
  const made = [];
  const supabase = { createClient: (u, k, o) => { made.push({ u, k, o }); return { id: 'cliente' }; } };
  const blocked = run({ WYRD_DB: { url: URL_DB, key: ANON }, supabase, get localStorage() { throw new Error('SecurityError'); } });
  assert.equal(blocked.wyrdDb.id, 'cliente');
  const st = made[0].o.auth.storage;
  st.setItem('a', 1);
  assert.equal(st.getItem('a'), '1');
  st.removeItem('a');
  assert.equal(st.getItem('a'), null);
  const mem = new Map();
  const ls = { setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k), getItem: (k) => mem.get(k) ?? null };
  run({ WYRD_DB: { url: URL_DB, key: ANON }, supabase, localStorage: ls });
  assert.equal(made[1].o.auth.storage, ls);
  const none = run({ supabase });                                    // sin config no hace nada
  assert.equal(none.wyrdDb, undefined);
});

test('la librería del repo existe, pesa menos de 10 MB y publicar no la marca como secreto', async () => {
  const umd = await readSupabaseUmd();
  assert.ok(umd.length > 50_000 && umd.length < 10 * 1024 * 1024);
  assert.deepEqual(scanSecrets([{ path: DB_VENDOR_PATH, text: umd.toString('utf8') }, { path: DB_CONFIG_PATH, text: configJs({ url: URL_DB, key: ANON }) }, { path: DB_HELPER_PATH, text: DB_HELPER_JS }]), []);
});

// ---- el endpoint ----
function world({ owner = 'u1', kind = 'static', dbRow = null, files } = {}) {
  const s = {
    project: { id: 'p1', user_id: owner, kind },
    db: dbRow,
    site: files ?? [
      { path: 'index.html', size_bytes: 10, stored_in: 'files' },
      { path: 'about/index.html', size_bytes: 10, stored_in: 'files' },
      { path: 'big.html', size_bytes: 3_000_000, stored_in: 'bucket' },
      { path: 'app.js', size_bytes: 5, stored_in: 'files' },
    ],
    text: new Map([['index.html', '<html><head></head><body>a</body></html>'], ['about/index.html', '<html><head></head><body>b</body></html>'], ['app.js', 'x']]),
    bin: new Map(), ensureCalls: [],
  };
  const repo = {
    async getProject(id) { return id === 'p1' ? s.project : null; },
    async getDbRow() { return s.db; },
    async listSiteFiles() { return s.site.map((f) => ({ ...f })); },
    async readTexts(_p, paths) { return new Map(paths.map((p) => [p, s.text.get(p) ?? ''])); },
    async writeTexts(_p, map) { for (const [p, c] of map) s.text.set(p, c); },
    async putBinary(_p, path, buf, ct) { s.bin.set(path, { size: buf.length, ct }); },
    async addSiteFile(row) { s.site.push({ path: row.path, size_bytes: row.size_bytes, stored_in: row.stored_in, content_type: row.content_type }); },
    async setSizes(_p, list) { for (const { path, size } of list) s.site.find((f) => f.path === path).size_bytes = size; },
  };
  return { s, repo };
}

async function start({ ensure, ...opts } = {}) {
  const w = world(opts);
  const app = express();
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  let flying = false;
  registerStaticDb(app, {
    repo: () => w.repo,
    requireOwner: async (req, res, id) => {
      if (id !== 'p1') { res.status(404).json({ error: 'Project not found' }); return false; }
      if (req.userId !== w.s.project.user_id) { res.status(403).json({ error: 'Forbidden' }); return false; }
      return true;
    },
    runEnsure: async (id, o) => {
      w.s.ensureCalls.push({ id, ...o });
      flying = true;
      try {
        const r = typeof ensure === 'function' ? await ensure(w.s) : { state: 'ready', url: URL_DB, anonKey: ANON };
        if (r.state === 'ready') w.s.db = { supabase_project_ref: 'abcdefghijklmnopqrst', supabase_anon_key: ANON };
        return r;
      } finally { flying = false; }
    },
    inFlight: () => flying,
    readUmd: async () => Buffer.from('/* umd */'),
    readTables: async () => [{ name: 'productos', access: 'catalog' }, { name: 'pedidos', access: 'inbox' }],
  });
  const server = http.createServer(app).listen(0);
  const call = (method, path, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path, headers }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null }));
    });
    req.on('error', reject); req.end();
  });
  return { ...w, connect: (h) => call('POST', '/api/projects/p1/static-db/connect', h), status: (h) => call('GET', '/api/projects/p1/static-db/status', h), tables: (h) => call('GET', '/api/projects/p1/static-db/tables', h), close: () => server.close() };
}

test('connect: escribe los tres archivos, etiqueta cada .html editable, y deja el índice al día', async () => {
  const w = await start();
  const r = await w.connect();
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { state: 'ready', connected: true, tagged: 2, skipped: 1 });   // big.html (almacén) no se toca
  assert.deepEqual(w.s.bin.get(DB_VENDOR_PATH), { size: 9, ct: 'text/javascript' });
  assert.ok(w.s.text.get(DB_CONFIG_PATH).includes(ANON));
  assert.doesNotMatch(w.s.text.get(DB_CONFIG_PATH), /service_role/);
  assert.equal(w.s.text.get(DB_HELPER_PATH), DB_HELPER_JS);
  assert.match(w.s.text.get('about/index.html'), /src="\.\.\/vendor\/supabase\.js" data-wyrd-db/);
  assert.ok(!w.s.text.get('app.js').includes('data-wyrd-db'));
  const row = (p) => w.s.site.find((f) => f.path === p);
  assert.equal(row(DB_VENDOR_PATH).stored_in, 'bucket');
  assert.equal(row(DB_CONFIG_PATH).stored_in, 'files');
  assert.equal(row('index.html').size_bytes, Buffer.byteLength(w.s.text.get('index.html')));
  w.close();
});

test('connect es idempotente: dos veces no duplican archivos, etiquetas ni crean otra base', async () => {
  const w = await start();
  await w.connect();
  const html1 = w.s.text.get('index.html');
  const rows = w.s.site.length;
  const r2 = await w.connect();
  assert.deepEqual(r2.body, { state: 'ready', connected: true, tagged: 0, skipped: 1 });
  assert.equal(w.s.text.get('index.html'), html1);
  assert.equal(w.s.site.length, rows);
  assert.equal((w.s.text.get('index.html').match(/data-wyrd-db/g) ?? []).length, 3);
  assert.deepEqual(w.s.ensureCalls.map((c) => c.create), [true, false]);   // la primera crea; la segunda ya solo termina
  w.close();
});

test('un .html agregado después recibe las etiquetas en el siguiente «Reconectar»', async () => {
  const w = await start();
  await w.connect();
  w.s.site.push({ path: 'nuevo.html', size_bytes: 5, stored_in: 'files' });
  w.s.text.set('nuevo.html', '<html><head></head></html>');
  const r = await w.connect();
  assert.equal(r.body.tagged, 1);
  assert.match(w.s.text.get('nuevo.html'), /data-wyrd-db/);
  w.close();
});

test('mientras la base se prepara responde 202 y no escribe nada; el estado lo dice', async () => {
  const w = await start({ ensure: async (s) => { s.db = { supabase_project_ref: 'abcdefghijklmnopqrst', supabase_anon_key: null }; return { state: 'preparing' }; } });
  const r = await w.connect();
  assert.equal(r.status, 202);
  assert.equal(w.s.bin.size, 0);
  assert.equal(w.s.text.has(DB_CONFIG_PATH), false);
  assert.deepEqual((await w.status()).body, { state: 'preparing', connected: false });
  w.close();
});

test('estado none / preparing / ready y connected', async () => {
  const w = await start();
  assert.deepEqual((await w.status()).body, { state: 'none', connected: false });
  w.s.db = { supabase_project_ref: 'abc', supabase_anon_key: null };
  assert.equal((await w.status()).body.state, 'preparing');
  w.s.db = { supabase_project_ref: 'abc', supabase_anon_key: ANON };
  assert.deepEqual((await w.status()).body, { state: 'ready', connected: false });
  await w.connect();
  assert.deepEqual((await w.status()).body, { state: 'ready', connected: true });
  w.close();
});

test('un proyecto generado se rechaza y no se crea nada; un dueño ajeno también', async () => {
  const g = await start({ kind: 'generated' });
  assert.equal((await g.connect()).status, 409);
  assert.equal((await g.status()).status, 409);
  assert.equal(g.s.ensureCalls.length, 0);
  g.close();
  const w = await start();
  assert.equal((await w.connect({ 'x-user': 'intruso' })).status, 403);
  assert.equal((await w.status({ 'x-user': 'intruso' })).status, 403);
  assert.equal(w.s.ensureCalls.length, 0);
  w.close();
});

test('si la base falla no se escribe nada y el detalle interno no sale al navegador', async () => {
  const f = await start({ ensure: async () => ({ state: 'failed', status: 502, error: 'bootstrap_failed: detalle interno' }) });
  const r = await f.connect();
  assert.equal(r.status, 502);
  assert.ok(!JSON.stringify(r.body).includes('detalle interno'));
  assert.equal(f.s.bin.size, 0);
  f.close();
});

test('si la llave que devuelve la base fuera de servicio, no se escribe ningún archivo', async () => {
  const w = await start({ ensure: async () => ({ state: 'ready', url: URL_DB, anonKey: SERVICE }) });
  const r = await w.connect();
  assert.equal(r.status, 502);
  assert.equal(w.s.bin.size, 0);
  assert.equal(w.s.text.has(DB_CONFIG_PATH), false);
  assert.ok(!w.s.text.get('index.html').includes('data-wyrd-db'));
  w.close();
});

test('sin sitio de sobra para los tres archivos (300) responde 413', async () => {
  const files = Array.from({ length: 299 }, (_, i) => ({ path: `p${i}.html`, size_bytes: 1, stored_in: 'files' }));
  const w = await start({ files });
  assert.equal((await w.connect()).status, 413);
  w.close();
});

test('D2: las tablas con su modo solo salen con base activa, solo al dueño y solo en un static', async () => {
  const w = await start();
  assert.deepEqual((await w.tables()).body, { tables: [] });                 // sin base: vacío, sin leer nada
  w.s.db = { supabase_project_ref: 'abc', supabase_anon_key: ANON };
  assert.deepEqual((await w.tables()).body, { tables: [{ name: 'productos', access: 'catalog' }, { name: 'pedidos', access: 'inbox' }] });
  assert.equal((await w.tables({ 'x-user': 'intruso' })).status, 403);
  w.close();
  const g = await start({ kind: 'generated' });
  assert.equal((await g.tables()).status, 409);
  g.close();
});
