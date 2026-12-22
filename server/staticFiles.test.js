// B-1: archivos del sitio sin la IA de Wyrd. Repositorio EN MEMORIA (como staticReplace.test.js): forge_files + bucket + forge_site_files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import sharp from 'sharp';
import { transform } from 'esbuild';
import { registerStaticFiles, toFileTree } from './staticFiles.js';

const TAG = '<script src="wyrd/db.js" data-wyrd-db></script>';
const HOME = `<!doctype html><html><head>${TAG}</head><body><h1>Hola</h1><img src="assets/vieja.webp"><a href="otra.html">x</a></body></html>`;

async function start({ live = {}, owner = 'u1', busy = new Set(), snapshotFails = false } = {}) {
  const s = { text: new Map(Object.entries(live)), bin: new Map(), rows: new Map(), snaps: [] };
  for (const [p, t] of s.text) s.rows.set(p, { path: p, size_bytes: t.length, stored_in: 'files' });
  const repo = {
    async getProject(id) { return id === 'p1' ? { id: 'p1', user_id: owner, kind: 'static' } : null; },
    async listSiteFiles() { return [...s.rows.values()]; },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.text.has(p)).map((p) => [p, s.text.get(p)])); },
    async writeTexts(_p, map) { for (const [k, v] of map) s.text.set(k, v); },
    async setSizes(_p, list) { for (const { path, size } of list) s.rows.get(path).size_bytes = size; },
    async removeText(_p, paths) { paths.forEach((p) => s.text.delete(p)); },
    async putBinary(_p, path, buf) { s.bin.set(path, buf); },
    async removeBinary(_p, paths) { paths.forEach((p) => s.bin.delete(p)); },
    async addSiteFile(row) { s.rows.set(row.path, row); },
    async removeSiteFilesByPath(_p, paths) { paths.forEach((p) => s.rows.delete(p)); },
  };
  const app = express();
  app.use(express.json({ limit: '30mb' }));
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  registerStaticFiles(app, {
    repo: () => repo, busy, transform,
    requireOwner: async (req, res, id) => { if (id !== 'p1') { res.status(404).json({ error: 'nf' }); return false; } return true; },
    snapshot: async (projectId, userId, label) => { if (snapshotFails) throw new Error('db caída'); s.snaps.push({ projectId, userId, label, files: new Map(s.text) }); },
  });
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: `/api/projects/p1/static-files${path}`, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return { s, call, close: () => server.close() };
}

const site = () => ({ 'index.html': HOME, 'otra.html': '<html><head></head><body>otra</body></html>', 'css/a.css': 'h1{color:red}', 'wyrd/db.js': 'x' });

test('cambiar un fragmento: se guarda, la versión de antes queda en Historial y la lista solo marca editables', async (t) => {
  const w = await start({ live: site() });
  t.after(w.close);
  const list = await w.call('GET', '');
  assert.deepEqual(list.body.files.filter((f) => f.editable).map((f) => f.path).sort(), ['css/a.css', 'index.html', 'otra.html']);
  const r = await w.call('POST', '/write', { changes: [{ path: 'index.html', old: '<h1>Hola</h1>', new: '<h1>Bienvenidos</h1>' }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.changed, ['index.html']);
  assert.match(w.s.text.get('index.html'), /Bienvenidos/);
  assert.equal(w.s.snaps.length, 1);
  assert.equal(w.s.snaps[0].label, 'Antes del cambio por Claude');
  assert.match(w.s.snaps[0].files.get('index.html'), /Hola/);   // la versión es la de ANTES
  assert.ok(w.s.snaps[0].files.has('wyrd/db.js'));   // todos los textos: al restaurar, el estudio borra los que falten
});

test('si un cambio quita las marcas de la base, vuelven solas', async (t) => {
  const w = await start({ live: site() });
  t.after(w.close);
  const r = await w.call('POST', '/write', { changes: [{ path: 'index.html', content: HOME.replace(TAG, '') }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.marcas_repuestas, ['index.html']);
  assert.match(w.s.text.get('index.html'), /data-wyrd-db/);
});

test('todo o nada: un cambio que no aplica, sintaxis rota o un borrado con referencias → nada se guarda ni se versiona', async (t) => {
  const w = await start({ live: site() });
  t.after(w.close);
  const bad = await w.call('POST', '/write', { changes: [{ path: 'css/a.css', old: 'red', new: 'blue' }, { path: 'index.html', old: 'no existe', new: 'x' }] });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'CHANGE_REJECTED');
  assert.equal(w.s.text.get('css/a.css'), 'h1{color:red}');
  const syntax = await w.call('POST', '/write', { changes: [{ path: 'app.js', content: 'function ( {' }] });
  assert.equal(syntax.body.code, 'CHECK_FAILED');
  assert.ok(!w.s.text.has('app.js'));
  const del = await w.call('POST', '/write', { changes: [{ path: 'otra.html', delete: true }] });
  assert.equal(del.body.code, 'CHECK_FAILED');
  assert.match(del.body.errors[0], /index\.html/);
  const wyrd = await w.call('POST', '/write', { changes: [{ path: 'wyrd/db.js', content: 'hack' }] });
  assert.equal(wyrd.status, 400);
  assert.equal(w.s.text.get('wyrd/db.js'), 'x');
  assert.equal(w.s.snaps.length, 0);
});

test('borrar un archivo que nadie nombra y crear uno nuevo en la misma lista', async (t) => {
  const w = await start({ live: { ...site(), 'viejo.css': 'p{}' } });
  t.after(w.close);
  const r = await w.call('POST', '/write', { changes: [{ path: 'viejo.css', delete: true }, { path: 'nueva.html', content: '<html><head></head><body>n</body></html>' }] });
  assert.equal(r.status, 200);
  assert.ok(!w.s.rows.has('viejo.css') && !w.s.text.has('viejo.css'));
  assert.match(w.s.text.get('nueva.html'), /data-wyrd-db/);   // página nueva en un sitio con base: también lleva las marcas
  assert.equal(w.s.rows.get('nueva.html').stored_in, 'files');
});

test('candado: con un retoque en curso no cambia nada; sin la versión de antes tampoco', async (t) => {
  const busy = new Set(['p1']);
  const w = await start({ live: site(), busy });
  t.after(w.close);
  const r = await w.call('POST', '/write', { changes: [{ path: 'css/a.css', old: 'red', new: 'blue' }] });
  assert.equal(r.status, 409);
  busy.clear();
  const w2 = await start({ live: site(), snapshotFails: true });
  t.after(w2.close);
  const r2 = await w2.call('POST', '/write', { changes: [{ path: 'css/a.css', old: 'red', new: 'blue' }] });
  assert.equal(r2.body.code, 'SNAPSHOT_FAILED');
  assert.equal(w2.s.text.get('css/a.css'), 'h1{color:red}');
});

test('sitio de otra persona: no se lee ni se cambia', async (t) => {
  const w = await start({ live: site(), owner: 'otro' });
  t.after(w.close);
  assert.equal((await w.call('POST', '/read', { path: 'index.html' })).status, 404);
  assert.equal((await w.call('POST', '/write', { changes: [{ path: 'css/a.css', old: 'red', new: 'blue' }] })).status, 404);
});

test('leer por partes y no leer wyrd/; buscar', async (t) => {
  const big = `<html>${'a'.repeat(20000)}</html>`;
  const w = await start({ live: { ...site(), 'grande.html': big } });
  t.after(w.close);
  const p1 = await w.call('POST', '/read', { path: 'grande.html' });
  assert.equal(p1.body.text.length, 15000);
  const p2 = await w.call('POST', '/read', { path: 'grande.html', from: p1.body.next_from });
  assert.equal(p1.body.text + p2.body.text, big);
  assert.equal(p2.body.next_from, undefined);
  assert.equal((await w.call('POST', '/read', { path: 'wyrd/db.js' })).status, 404);
  assert.match((await w.call('POST', '/search', { query: 'hola' })).body.result, /index\.html:1/);
});

test('foto: entra como WebP con nombre nuevo, nunca pisa otra; Word no entra al sitio', async (t) => {
  const w = await start({ live: site() });
  t.after(w.close);
  w.s.rows.set('assets/recuperacion.webp', { path: 'assets/recuperacion.webp', size_bytes: 5, stored_in: 'bucket' });
  const png = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#c00' } }).png().toBuffer();
  const r = await w.call('POST', '/add', { name: 'Recuperación.png', data: png.toString('base64') });
  assert.equal(r.status, 200);
  assert.equal(r.body.path, 'assets/recuperacion-2.webp');
  assert.equal(r.body.width, 40);
  assert.equal(w.s.rows.get(r.body.path).stored_in, 'bucket');
  assert.ok(w.s.bin.has(r.body.path));
  const docx = await w.call('POST', '/add', { name: 'texto.docx', data: Buffer.from('PK....').toString('base64') });
  assert.equal(docx.body.code, 'NOT_SITE_FILE');
});

test('toFileTree: el mismo árbol que el estudio', () => {
  assert.deepEqual(toFileTree(new Map([['index.html', 'a'], ['css/a.css', 'b']])), { 'index.html': { file: { contents: 'a' } }, css: { directory: { 'a.css': { file: { contents: 'b' } } } } });
});
