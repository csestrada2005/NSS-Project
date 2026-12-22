import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { DB_CONFIG_PATH, DB_HELPER_JS, DB_HELPER_PATH, DB_VENDOR_PATH, configJs, dbTags, injectDbTags, readSupabaseUmd, refreshVendorIfConnected, registerStaticDb } from './staticDb.js';
import { scanSecrets } from './staticPublish.js';

// D1 (2026-11-13): inyección de etiquetas (pura) y el endpoint con un repositorio EN MEMORIA y un runEnsure falso.
const jwt = (role) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ role, ref: 'abcdefghijklmnopqrst' })).toString('base64url')}.firmafirmafirma`;
const ANON = jwt('anon');
const SERVICE = jwt('service_role');
const URL_DB = 'https://abcdefghijklmnopqrst.supabase.co';
const ROW = '123e4567-e89b-12d3-a456-426614174000';
const SCHEMA = [
  { name: 'productos', access: 'catalog', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'nombre', type: 'text', required: true }, { name: 'precio', type: 'numeric', required: false }] },
  { name: 'pedidos', access: 'inbox', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'cliente', type: 'text', required: true }] },
];
const patchCall = (port, body, headers = {}) => new Promise((resolve, reject) => {
  const rq = http.request({ port, method: 'PATCH', path: '/api/projects/p1/static-db/rows', headers: { 'content-type': 'application/json', ...headers } }, (res) => {
    let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null }));
  });
  rq.on('error', reject); rq.end(JSON.stringify(body));
});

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
  // vista previa aislada: sin Web Locks cada consulta fallaba; el candado propio no bloquea y devuelve lo que devuelva la función
  const lock = made[0].o.auth.lock;
  assert.equal(typeof lock, 'function');
  assert.equal(lock('lock:x', 1000, () => 'resultado'), 'resultado');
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
    bin: new Map(), bytes: new Map(), ensureCalls: [], sqlRuns: [], rowExists: true,
  };
  const repo = {
    async getProject(id) { return id === 'p1' ? s.project : null; },
    async getDbRow() { return s.db; },
    async listSiteFiles() { return s.site.map((f) => ({ ...f })); },
    async readTexts(_p, paths) { return new Map(paths.map((p) => [p, s.text.get(p) ?? ''])); },
    async writeTexts(_p, map) { for (const [p, c] of map) s.text.set(p, c); },
    async putBinary(_p, path, buf, ct) { s.bin.set(path, { size: buf.length, ct }); s.bytes.set(path, Buffer.from(buf)); },
    async readBinary(_p, path) { return s.bytes.get(path) ?? null; },
    async removeBinary(_p, paths) { for (const p of paths) { s.bin.delete(p); s.bytes.delete(p); } },
    async removeText(_p, paths) { for (const p of paths) s.text.delete(p); },
    async removeSiteFilesByPath(_p, paths) { s.site = s.site.filter((f) => !paths.includes(f.path)); },
    async addSiteFile(row) { s.site.push({ path: row.path, size_bytes: row.size_bytes, stored_in: row.stored_in, content_type: row.content_type }); },
    async setSizes(_p, list) { for (const { path, size } of list) s.site.find((f) => f.path === path).size_bytes = size; },
  };
  return { s, repo };
}

async function start({ ensure, appUrl = '', ...opts } = {}) {
  const w = world(opts);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  let flying = false;
  registerStaticDb(app, {
    appUrl: () => appUrl,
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
    readSchema: async () => SCHEMA,
    runSql: async (_p, sql) => { w.s.sqlRuns.push(sql); if (w.s.sqlReply) return w.s.sqlReply(sql); return /^select id/.test(sql) ? (w.s.rowExists ? [{ id: ROW }] : []) : []; },
  });
  const server = http.createServer(app).listen(0);
  const call = (method, path, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method, path, headers }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null }));
    });
    req.on('error', reject); req.end();
  });
  const put = (path, body, headers = {}) => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method: 'PUT', path, headers: { 'content-type': 'application/json', ...headers } }, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null })); });
    rq.on('error', reject); rq.end(JSON.stringify(body));
  });
  const send = (method, path, body) => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method, path, headers: { 'content-type': 'application/json' } }, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null })); });
    rq.on('error', reject); rq.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return { ...w, send, put, patch: (body, h = {}) => patchCall(server.address().port, body, h), connect: (h) => call('POST', '/api/projects/p1/static-db/connect', h), status: (h) => call('GET', '/api/projects/p1/static-db/status', h), tables: (h) => call('GET', '/api/projects/p1/static-db/tables', h), close: () => server.close() };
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

test('A5: connect escribe SIEMPRE la librería de Wyrd aunque el sitio traiga un vendor/supabase.js (en texto o en el almacén)', async () => {
  for (const stored_in of ['files', 'bucket']) {
    const w = await start({ files: [
      { path: 'index.html', size_bytes: 10, stored_in: 'files' },
      { path: DB_VENDOR_PATH, size_bytes: 4, stored_in },
    ] });
    w.s.text.set('index.html', '<html><head></head></html>');
    if (stored_in === 'files') w.s.text.set(DB_VENDOR_PATH, 'FAKE'); else w.s.bytes.set(DB_VENDOR_PATH, Buffer.from('FAKE'));
    assert.equal((await w.connect()).status, 200);
    assert.equal(w.s.bytes.get(DB_VENDOR_PATH).toString(), '/* umd */', stored_in);
    assert.equal(w.s.text.has(DB_VENDOR_PATH), false);
    const rows = w.s.site.filter((x) => x.path === DB_VENDOR_PATH);
    assert.deepEqual(rows.map((x) => [x.stored_in, x.size_bytes]), [['bucket', 9]]);
    w.close();
  }
});

test('A5: el estado dice «no al día» si la librería guardada no es la vigente, y reconectar la repone', async () => {
  const w = await start();
  await w.connect();
  assert.equal((await w.status()).body.connected, true);
  w.s.bytes.set(DB_VENDOR_PATH, Buffer.from('FAKE'));
  assert.equal((await w.status()).body.connected, false);
  await w.connect();
  assert.equal((await w.status()).body.connected, true);
  w.close();
});

test('A5: al publicar, un sitio ya conectado recupera la librería vigente; uno sin conectar no se toca', async () => {
  const w = await start();
  await w.connect();
  w.s.bytes.set(DB_VENDOR_PATH, Buffer.from('FAKE'));
  assert.equal(await refreshVendorIfConnected(w.repo, 'p1', async () => Buffer.from('/* umd */')), true);
  assert.equal(w.s.bytes.get(DB_VENDOR_PATH).toString(), '/* umd */');
  assert.equal(await refreshVendorIfConnected(w.repo, 'p1', async () => Buffer.from('/* umd */')), false);   // ya vigente: no escribe
  w.close();
  const n = await start();
  assert.equal(await refreshVendorIfConnected(n.repo, 'p1', async () => Buffer.from('/* umd */')), false);
  assert.equal(n.s.bytes.size, 0);
  n.close();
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

test('estado: un sitio con el ayudante VIEJO (sin el candado) no cuenta como conectado hasta que se reescribe', async () => {
  const w = await start();
  await w.connect();
  assert.equal((await w.status()).body.connected, true);
  w.s.text.set(DB_HELPER_PATH, DB_HELPER_JS.replace(/ *var lock[^\n]*\n/, '').replace(', lock: lock', ''));   // el db.js de antes del arreglo
  assert.equal((await w.status()).body.connected, false);
  await w.connect();                                                 // lo que hace el panel una vez al abrirse
  assert.equal(w.s.text.get(DB_HELPER_PATH), DB_HELPER_JS);
  assert.equal((await w.status()).body.connected, true);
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

test('sin sitio de sobra para los tres archivos (3000) responde 413', async () => {
  const files = Array.from({ length: 2999 }, (_, i) => ({ path: `p${i}.html`, size_bytes: 1, stored_in: 'files' }));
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

test('B: cambiar una celda — con base, dueño, tabla editable; guarda con UN update y avisa si la fila ya no existe', async () => {
  const w = await start({ dbRow: { supabase_project_ref: 'abc', supabase_anon_key: ANON } });
  const ok = await w.patch({ table: 'productos', id: ROW, column: 'precio', value: 700 });
  assert.deepEqual([ok.status, ok.body], [200, { ok: true }]);
  assert.equal(w.s.sqlRuns.length, 2);                                                // existe + update
  assert.match(w.s.sqlRuns[1], /^update public\."productos" set "precio" = 700 where id = /);
  w.s.sqlRuns.length = 0;
  w.s.rowExists = false;
  const gone = await w.patch({ table: 'productos', id: ROW, column: 'precio', value: 1 });
  assert.deepEqual([gone.status, gone.body.code], [404, 'NO_ROW']);
  assert.equal(w.s.sqlRuns.length, 1);                                                // solo la comprobación: no hubo update
  w.close();
});

test('B: el buzón es de solo lectura, el valor inválido y la columna id se rechazan SIN tocar la base', async () => {
  const w = await start({ dbRow: { supabase_project_ref: 'abc', supabase_anon_key: ANON } });
  assert.deepEqual((await w.patch({ table: 'pedidos', id: ROW, column: 'cliente', value: 'x' })).body.code, 'READ_ONLY');
  const bad = await w.patch({ table: 'productos', id: ROW, column: 'precio', value: 'abc' });
  assert.deepEqual([bad.status, bad.body.code, bad.body.type], [400, 'INVALID_VALUE', 'numeric']);
  assert.equal((await w.patch({ table: 'productos', id: ROW, column: 'id', value: ROW })).body.code, 'NO_COLUMN');
  assert.equal((await w.patch({ table: 'nada', id: ROW, column: 'x', value: 1 })).status, 404);
  assert.equal((await w.patch({ table: 'productos', id: ROW, column: 'precio' })).status, 400);        // sin valor
  assert.equal(w.s.sqlRuns.length, 0);
  w.close();
});

test('B: dueño ajeno, proyecto generado y sitio sin base se rechazan', async () => {
  const w = await start({ dbRow: { supabase_project_ref: 'abc', supabase_anon_key: ANON } });
  assert.equal((await w.patch({ table: 'productos', id: ROW, column: 'precio', value: 1 }, { 'x-user': 'intruso' })).status, 403);
  assert.equal(w.s.sqlRuns.length, 0);
  w.close();
  const g = await start({ kind: 'generated', dbRow: { supabase_project_ref: 'abc', supabase_anon_key: ANON } });
  assert.equal((await g.patch({ table: 'productos', id: ROW, column: 'precio', value: 1 })).status, 409);
  g.close();
  const n = await start();
  assert.equal((await n.patch({ table: 'productos', id: ROW, column: 'precio', value: 1 })).body.code, 'NO_DB');
  n.close();
});

test('D3b: wyrdAuth.google solo en el sitio publicado: en un marco, sin localStorage o sin config de Wyrd rechaza sin salir; publicado redirige a Wyrd', async () => {
  const gone = [];
  const loc = { origin: 'https://sitio.test', pathname: '/pedido', search: '?a=1', hash: '', assign: (u) => gone.push(u) };
  const run = (win) => { new Function('window', DB_HELPER_JS)(win); return win; };
  const supabase = { createClient: () => ({ auth: {} }) };
  const ls = { setItem() {}, removeItem() {}, getItem: () => null };
  const base = { WYRD_DB: { url: URL_DB, key: ANON, app: 'https://wyrd.test', project: 'p1' }, supabase, localStorage: ls, location: loc };
  const self = {};
  for (const [name, extra] of [['en un marco', { self: {}, top: {} }], ['sin localStorage', { localStorage: null }], ['sin config de Wyrd', { WYRD_DB: { url: URL_DB, key: ANON } }]]) {
    const win = run({ ...base, ...extra, ...(extra.self ? {} : { self, top: self }) });
    await assert.rejects(() => win.wyrdAuth.google(), /funciona en el sitio publicado/, name);
  }
  assert.equal(gone.length, 0);
  const fetched = [];
  const withMode = (mode, oauth = []) => run({ ...base, self, top: self, fetch: async (u) => { fetched.push(u); return { json: async () => ({ mode }) }; },
    supabase: { createClient: () => ({ auth: { signInWithOAuth: async (a) => { oauth.push(a); return { error: null }; } } }) } });
  void withMode('wyrd').wyrdAuth.google();                             // modo wyrd: va a Wyrd con el origin y la ruta de vuelta
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fetched[0], 'https://wyrd.test/api/public/site/p1/google/mode');
  assert.equal(gone.length, 1);
  const u = new URL(gone[0]);
  assert.equal(u.origin + u.pathname, 'https://wyrd.test/api/public/site/p1/google/start');
  assert.equal(u.searchParams.get('origin'), 'https://sitio.test');
  assert.equal(u.searchParams.get('ret'), '/pedido?a=1');
  const oauth = [];                                                     // modo own: Supabase hace el OAuth y vuelve a esta misma página (sin fragmento)
  void withMode('own', oauth).wyrdAuth.google();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(oauth, [{ provider: 'google', options: { redirectTo: 'https://sitio.test/pedido?a=1' } }]);
  assert.equal(gone.length, 1);
  await assert.rejects(() => withMode('off').wyrdAuth.google(), /no está activado/);
  await assert.rejects(() => run({ ...base, self, top: self, fetch: async () => { throw new Error('red'); } }).wyrdAuth.google(), /No se pudo conectar/);
});

test('D3b: al volver de Google el pase del # se canjea una vez y se borra de la dirección; un error avisa con un evento', async () => {
  const self = {};
  const calls = []; const events = []; const urls = [];
  const mk = (hash, otp) => ({
    WYRD_DB: { url: URL_DB, key: ANON, app: 'https://wyrd.test', project: 'p1' }, localStorage: { setItem() {}, removeItem() {}, getItem: () => null }, self, top: self,
    supabase: { createClient: () => ({ auth: { verifyOtp: async (a) => { calls.push(a); return otp; } } }) },
    location: { origin: 'https://sitio.test', pathname: '/pedido', search: '?a=1', hash, assign() {} },
    history: { replaceState: (_s, _t, u) => urls.push(u) },
    dispatchEvent: (e) => events.push(e.type), CustomEvent: class { constructor(type) { this.type = type; } },
  });
  const run = (win) => { new Function('window', 'CustomEvent', DB_HELPER_JS)(win, win.CustomEvent); };
  run(mk('#wyrd_pass=abc123', { error: null }));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, [{ token_hash: 'abc123', type: 'magiclink' }]);
  assert.deepEqual(urls, ['/pedido?a=1']);
  assert.deepEqual(events, []);
  run(mk('#wyrd_pass=malo', { error: { message: 'x' } }));
  run(mk('#wyrd_error=1', null));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(events, ['wyrd:google-error', 'wyrd:google-error']);
  calls.length = 0; run(mk('', { error: null }));                       // sin # no se canjea nada
  assert.equal(calls.length, 0);
});

test('D3b: la config lleva la dirección de Wyrd y el id del proyecto; un sitio sin ellos se reconecta (pero solo si Wyrd conoce su dirección)', async () => {
  const w = await start({ appUrl: 'https://wyrd.test' });
  await w.connect();
  assert.match(w.s.text.get(DB_CONFIG_PATH), /"app":"https:\/\/wyrd.test","project":"p1"/);
  assert.equal((await w.status()).body.connected, true);
  w.s.text.set(DB_CONFIG_PATH, configJs({ url: URL_DB, key: ANON }));   // config de antes de D3b
  assert.equal((await w.status()).body.connected, false);
  await w.connect();
  assert.equal((await w.status()).body.connected, true);
  w.close();
});

test('D4: el dueño cambia el acceso de administradores de una tabla (sube o baja); sin roles encendidos los enciende al subir', async () => {
  const w = await start();
  try {
  await w.connect();
  const A = '/api/projects/p1/static-db/tables';
  const up = await w.put(`${A}/productos/admin`, { level: 'manage' });
  assert.deepEqual([up.status, up.body], [200, { ok: true, admin: 'manage' }]);
  assert.match(w.s.sqlRuns.at(-1), /create table if not exists public\.wyrd_roles[\s\S]*create policy wyrd_admin_delete on public\."productos"/);
  const down = await w.put(`${A}/productos/admin`, { level: 'none' });
  assert.equal(down.status, 200);
  assert.doesNotMatch(w.s.sqlRuns.at(-1), /wyrd_roles|create policy/);               // bajar: solo quita reglas y marca, no enciende nada
  assert.match(w.s.sqlRuns.at(-1), /drop policy if exists wyrd_admin_select on public\."productos"/);
  assert.equal((await w.put(`${A}/productos/admin`, { level: 'todo' })).status, 400);
  assert.equal((await w.put(`${A}/wyrd_roles/admin`, { level: 'manage' })).status, 404);   // wyrd_roles no es una tabla elegible
  assert.equal((await w.put(`${A}/no_existe/admin`, { level: 'read' })).status, 404);
  const n = w.s.sqlRuns.length;
  assert.equal((await w.put(`${A}/productos/admin`, { level: 'read' }, { 'x-user': 'otro' })).status, 403);   // no es el dueño
  assert.equal(w.s.sqlRuns.length, n);
  } finally { w.close(); }
});

// B-2: filas desde el MCP con las reglas del chat.
test('B-2: esquema y filas; las tablas de visitantes solo dan su cuenta; sin base = NO_DB', async (t) => {
  const none = await start();
  t.after(none.close);
  assert.equal((await none.send('GET', '/api/projects/p1/static-db/schema')).body.code, 'NO_DB');
  const w = await start({ dbRow: { supabase_project_ref: 'abcdefghijklmnopqrst', supabase_anon_key: ANON } });
  t.after(w.close);
  w.s.sqlReply = (sql) => (/count\(\*\)/.test(sql) ? [{ n: 7 }] : [{ id: ROW, nombre: 'Pan', precio: 10 }]);
  const sch = await w.send('GET', '/api/projects/p1/static-db/schema');
  assert.deepEqual(sch.body.tables.map((x) => [x.name, x.access]), [['productos', 'catalog'], ['pedidos', 'inbox']]);
  assert.equal((await w.send('GET', '/api/projects/p1/static-db/rows?table=productos')).body.rows[0].nombre, 'Pan');
  const inbox = await w.send('GET', '/api/projects/p1/static-db/rows?table=pedidos');
  assert.equal(inbox.body.rows_count, 7);
  assert.equal(inbox.body.rows, undefined);   // los datos de visitantes no salen
});

test('B-2: cambiar filas devuelve cómo estaban; fila inexistente o tabla de visitantes = nada cambia', async (t) => {
  const w = await start({ dbRow: { supabase_project_ref: 'abcdefghijklmnopqrst', supabase_anon_key: ANON } });
  t.after(w.close);
  w.s.sqlReply = (sql) => (/^select \*/.test(sql) ? [{ id: ROW, nombre: 'Pan', precio: 10 }] : []);
  const ok = await w.send('POST', '/api/projects/p1/static-db/rows/update', { table: 'productos', changes: [{ id: ROW, set: { precio: 12 } }] });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.antes, [{ id: ROW, precio: 10 }]);
  assert.match(w.s.sqlRuns.at(-1), /^update public\."?productos"? set "?precio"? = 12/);
  const runs = w.s.sqlRuns.length;
  w.s.sqlReply = () => [];
  assert.equal((await w.send('POST', '/api/projects/p1/static-db/rows/update', { table: 'productos', changes: [{ id: ROW, set: { precio: 1 } }] })).body.code, 'NO_ROW');
  const inbox = await w.send('POST', '/api/projects/p1/static-db/rows/update', { table: 'pedidos', changes: [{ id: ROW, set: { cliente: 'x' } }] });
  assert.equal(inbox.body.code, 'CHANGE_REJECTED');
  assert.equal(w.s.sqlRuns.length, runs + 1);   // solo la lectura del NO_ROW; ningún update
});

test('B-2: agregar filas valida columnas y no crea tablas', async (t) => {
  const w = await start({ dbRow: { supabase_project_ref: 'abcdefghijklmnopqrst', supabase_anon_key: ANON } });
  t.after(w.close);
  const ok = await w.send('POST', '/api/projects/p1/static-db/rows/insert', { table: 'productos', rows: [{ nombre: 'Pan', precio: 10 }] });
  assert.equal(ok.status, 200);
  assert.match(w.s.sqlRuns.at(-1), /insert into public\."?productos"?/);
  const bad = await w.send('POST', '/api/projects/p1/static-db/rows/insert', { table: 'productos', rows: [{ id: ROW, nombre: 'x' }] });
  assert.equal(bad.body.code, 'CHANGE_REJECTED');
  assert.equal((await w.send('POST', '/api/projects/p1/static-db/rows/insert', { table: 'nueva', rows: [{ a: 1 }] })).body.code, 'CHANGE_REJECTED');
  assert.ok(!w.s.sqlRuns.some((q) => /create table/i.test(q)));
});
