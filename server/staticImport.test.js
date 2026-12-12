import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { registerStaticImport } from './staticImport.js';

// Importar un sitio estático (A1, 2026-11-10): el endpoint con un repositorio EN MEMORIA. Aquí vive lo delicado: el servidor
// escribe con llave de servicio, así que debe negarse con proyectos ajenos, con archivos, ya importados o con rutas malas.
function world({ kind = 'generated', owner = 'u1', files = [], recentStatic = 0 } = {}) {
  const s = {
    project: { id: 'p1', user_id: owner, kind },
    text: new Map(files.map((p) => [p, 'x'])), bin: new Map(), site: [], recentStatic, calls: [],
  };
  const repo = {
    async getProject(id) { return id === 'p1' ? s.project : null; },
    async countRecentStatic() { return s.recentStatic; },
    async listSiteFiles() { return [...s.site]; },
    async listFilePaths() { return [...s.text.keys()]; },
    async putText(_p, path, content) { s.text.set(path, content); },
    async removeText(_p, paths) { paths.forEach((p) => s.text.delete(p)); },
    async putBinary(_p, path, buf, ct) { s.bin.set(path, { size: buf.length, ct }); },
    async removeBinary(_p, paths) { paths.forEach((p) => s.bin.delete(p)); },
    async addSiteFile(row) { if (s.failAdd) throw new Error('boom'); s.site.push(row); },
    async removeSiteFiles() { s.site = []; },
    async markStatic() { if (s.project.kind !== 'generated') return false; s.project.kind = 'static'; return true; },
  };
  return { s, repo };
}

async function start({ enabled = true, ...opts } = {}) {
  const w = world(opts);
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  registerStaticImport(app, {
    repo: () => w.repo,
    enabled: () => enabled,
    requireOwner: async (req, res, id) => {
      if (id !== 'p1') { res.status(404).json({ error: 'Project not found' }); return false; }
      if (req.userId !== w.s.project.user_id) { res.status(403).json({ error: 'Forbidden' }); return false; }
      return true;
    },
  });
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const put = (path, content, headers) => call('POST', '/api/projects/p1/static-import/files', { path, data: Buffer.from(content).toString('base64') }, headers);
  return { ...w, call, put, close: () => server.close() };
}

test('sube texto a forge_files y lo grande/binario al almacén, y termina marcando static', async () => {
  const w = await start();
  try {
    assert.deepEqual((await w.put('index.html', '<html></html>')).body, { ok: true, path: 'index.html', stored_in: 'files' });
    assert.equal((await w.put('assets/a.png', Buffer.from([1, 2, 3]))).body.stored_in, 'bucket');
    assert.equal((await w.put('vendor/big.js', 'a'.repeat(400 * 1024))).body.stored_in, 'bucket');   // texto de más de 300 KB
    assert.equal((await w.put('x.js', Buffer.from([0xff, 0xfe, 0xfd]))).body.stored_in, 'bucket');   // «texto» que no es UTF-8
    assert.deepEqual([...w.s.text.keys()], ['index.html']);
    assert.equal(w.s.bin.get('assets/a.png').ct, 'image/png');
    assert.equal(w.s.project.kind, 'generated');                       // hasta terminar NO está marcado
    const done = await w.call('POST', '/api/projects/p1/static-import/finish');
    assert.deepEqual([done.status, done.body.ok, done.body.files], [200, true, 4]);
    assert.equal(w.s.project.kind, 'static');
    assert.equal((await w.put('otra.css', 'a{}')).status, 409);        // ya importado: no se le agrega nada
  } finally { w.close(); }
});

test('rutas malas, tipos fuera de lista, package.json y archivos vacíos se rechazan en el SERVIDOR', async () => {
  const w = await start();
  try {
    assert.equal((await w.put('../x.js', 'a')).body.code, 'BAD_PATH');
    assert.equal((await w.put('a/../../x.js', 'a')).body.code, 'BAD_PATH');
    assert.equal((await w.put('/etc/passwd', 'a')).body.code, 'BAD_PATH');
    assert.equal((await w.put('a\\b.js', 'a')).body.code, 'BAD_PATH');
    assert.equal((await w.put('run.exe', 'a')).body.code, 'BAD_TYPE');
    assert.equal((await w.put('.env', 'a')).body.code, 'BAD_TYPE');
    assert.equal((await w.put('package.json', '{}')).body.code, 'PACKAGE_JSON');
    assert.equal((await w.put('vacio.css', '')).body.code, 'EMPTY');
    assert.equal((await w.call('POST', '/api/projects/p1/static-import/files', { path: 5, data: 'x' })).status, 400);
    assert.equal(w.s.site.length + w.s.text.size + w.s.bin.size, 0);   // nada quedó guardado
  } finally { w.close(); }
});

test('topes del servidor: 3001.º archivo, 10 MB por archivo, 80 MB en total, duplicado', async () => {
  const w = await start();
  try {
    assert.equal((await w.put('a.css', 'a')).status, 200);
    assert.equal((await w.put('a.css', 'b')).body.code, 'DUPLICATE');
    assert.equal((await w.put('big.mp4', Buffer.alloc(10 * 1024 * 1024 + 1, 1))).body.code, 'TOO_LARGE');
    w.s.text.clear();
    w.s.site = Array.from({ length: 3000 }, (_, i) => ({ path: `f${i}.css`, size_bytes: 1, stored_in: 'bucket' }));
    assert.equal((await w.put('uno-mas.css', 'a')).body.code, 'TOO_MANY');
    w.s.site = [{ path: 'v1.mp4', size_bytes: 75 * 1024 * 1024, stored_in: 'bucket' }];
    assert.equal((await w.put('v3.mp4', Buffer.alloc(8 * 1024 * 1024, 1))).body.code, 'TOO_LARGE');   // 83 MB > 80 MB
  } finally { w.close(); }
});

test('proyecto ajeno, con archivos propios, ya static, inexistente o con la función apagada: se niega', async () => {
  const other = await start();
  try { assert.equal((await other.put('index.html', 'a', { 'x-user': 'u2' })).status, 403); assert.equal(other.s.text.size, 0); } finally { other.close(); }

  const withFiles = await start({ files: ['src/main.tsx'] });
  try { assert.equal((await withFiles.put('index.html', 'a')).body.code, 'NOT_EMPTY'); assert.equal(withFiles.s.text.size, 1); } finally { withFiles.close(); }

  const already = await start({ kind: 'static' });
  try { assert.equal((await already.put('index.html', 'a')).body.code, 'NOT_EMPTY'); } finally { already.close(); }

  const off = await start({ enabled: false });
  try {
    assert.equal((await off.put('index.html', 'a')).status, 404);
    assert.equal((await off.call('POST', '/api/projects/p1/static-import/finish')).status, 404);
    assert.equal((await off.call('POST', '/api/projects/p1/static-import/abort')).status, 404);
    assert.deepEqual((await off.call('GET', '/api/static-import/config')).body, { enabled: false });
  } finally { off.close(); }

  const on = await start();
  try {
    assert.deepEqual((await on.call('GET', '/api/static-import/config')).body, { enabled: true });
    assert.equal((await on.call('POST', '/api/projects/nope/static-import/files', { path: 'a.css', data: 'YQ==' })).status, 404);
  } finally { on.close(); }
});

test('importación 11 del día: se rechaza con mensaje; la 10.ª todavía pasa', async () => {
  const ten = await start({ recentStatic: 10 });
  try {
    const r = await ten.put('index.html', 'a');
    assert.deepEqual([r.status, r.body.code], [429, 'DAILY_LIMIT']);
    assert.match(r.body.error, /10 sitios importados por día/);
  } finally { ten.close(); }
  const nine = await start({ recentStatic: 9 });
  try { assert.equal((await nine.put('index.html', 'a')).status, 200); } finally { nine.close(); }
});

test('finish sin index.html no marca nada; abort borra SOLO lo importado y deja otros archivos', async () => {
  const w = await start();
  try {
    await w.put('a.css', 'a');
    await w.put('img.png', Buffer.from([1]));
    const noIndex = await w.call('POST', '/api/projects/p1/static-import/finish');
    assert.deepEqual([noIndex.status, noIndex.body.code], [400, 'NO_INDEX']);
    assert.equal(w.s.project.kind, 'generated');
    const ab = await w.call('POST', '/api/projects/p1/static-import/abort');
    assert.equal(ab.status, 200);
    assert.equal(w.s.text.size + w.s.bin.size + w.s.site.length, 0);
  } finally { w.close(); }

  const keep = await start({ files: ['src/main.tsx'] });            // un proyecto con archivos ajenos a la importación
  try {
    const ab = await keep.call('POST', '/api/projects/p1/static-import/abort');
    assert.equal(ab.status, 200);
    assert.deepEqual([...keep.s.text.keys()], ['src/main.tsx']);    // no se tocó
  } finally { keep.close(); }

  const done = await start({ kind: 'static' });
  try { assert.equal((await done.call('POST', '/api/projects/p1/static-import/abort')).body.code, 'ALREADY_STATIC'); } finally { done.close(); }
});

test('si el índice falla tras guardar el archivo, el archivo se limpia y responde 502 sin colgarse', async () => {
  const w = await start();
  try {
    w.s.failAdd = true;
    const r = await w.put('index.html', 'a');
    assert.deepEqual([r.status, r.body.code], [502, 'UPLOAD_FAILED']);
    assert.equal(w.s.text.size, 0);
    const b = await w.put('x.png', Buffer.from([1]));
    assert.equal(b.status, 502);
    assert.equal(w.s.bin.size, 0);
  } finally { w.close(); }
});

test('4 a la vez: a media subida un archivo guardado sin su fila aún NO da «ya tiene archivos»; al terminar se cuentan los topes de verdad', async () => {
  const w = await start();
  try {
    assert.equal((await w.put('index.html', '<h1>hola</h1>')).status, 200);            // el primero va solo: aquí se revisó «vacío»
    w.s.text.set('b.css', 'x');                                                          // otro archivo en camino: guardado, sin fila
    assert.equal((await w.put('a.css', 'body{}')).status, 200);
    w.s.text.delete('b.css');
    // Tres que llegaron juntos pasaron el tope por archivo: finish lo atrapa.
    for (let i = 0; i < 3000; i++) w.s.site.push({ path: `x${i}.css`, size_bytes: 1, stored_in: 'files' });
    const fin = await w.call('POST', '/api/projects/p1/static-import/finish');
    assert.deepEqual([fin.status, fin.body.code, w.s.project.kind], [413, 'TOO_MANY', 'generated']);
  } finally { w.close(); }
});
