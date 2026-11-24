import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import express from 'express';
import { createSitePreview, invalidateSitePreview, newToken } from './sitePreview.js';

// B6: índice del sitio en memoria, caché de textos, compresión y topes. La fuente falsa cuenta cuántas veces se le pregunta.
const ENV = { PREVIEW_HOST: 'preview.test', APP_URL: 'https://app.wyrd.test' };
const TOKEN = newToken();
const HOST = `${TOKEN}.preview.test`;
const BIG_TEXT = 'a { color: red; }\n'.repeat(200);

function build(initial) {
  const state = { files: initial, created: '2026-11-24T10:00:00.000Z', stat: 0, list: 0, text: 0 };
  const row = (f) => ({ size_bytes: f.body.length, content_type: f.type, stored_in: 'files', created_at: state.created });
  const makeSource = () => ({
    async list() { state.list++; return new Map(Object.entries(state.files).map(([p, f]) => [p, row(f)])); },
    async stat(p) { state.stat++; return state.files[p] ? row(state.files[p]) : null; },
    async openText(p) { state.text++; return state.files[p] ? Buffer.from(state.files[p].body) : null; },
    async openObject() { return null; },
  });
  const sp = createSitePreview({ env: ENV, log: () => {}, resolveTarget: async () => ({ projectId: `p-${TOKEN}`, versionId: null, kind: 'preview' }), makeSource });
  const app = express();
  app.use(sp.middleware);
  const server = http.createServer(app).listen(0);
  const call = (path, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, path, headers: { host: HOST, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
  return { state, call, pid: `p-${TOKEN}`, close: () => server.close() };
}

test('el índice se pide una sola vez para todo el sitio, y el 304 no toca la base', async () => {
  const s = build({ 'index.html': { type: 'text/html', body: '<p>hola</p>' }, 'a.css': { type: 'text/css', body: 'a{}' } });
  try {
    const first = await s.call('/');
    await s.call('/a.css');
    assert.equal(s.state.list, 1);
    assert.equal(s.state.stat, 0);
    const text = s.state.text;
    const again = await s.call('/', { 'if-none-match': first.headers.etag });
    assert.equal(again.status, 304);
    assert.equal(s.state.text, text);                       // el 304 se responde con el índice: ni stat ni lectura del texto
    assert.equal(s.state.list, 1);
  } finally { s.close(); }
});

test('el texto se lee una vez y un aviso de cambio borra el índice: se ve lo nuevo', async () => {
  const s = build({ 'index.html': { type: 'text/html', body: 'uno' } });
  try {
    await s.call('/'); await s.call('/');
    assert.equal(s.state.text, 1);
    s.state.files['index.html'].body = 'dos';                // mismo tamaño que antes
    s.state.created = '2026-11-24T10:05:00.000Z';           // lo que hace setSizes al editar
    invalidateSitePreview(s.pid);
    const r = await s.call('/');
    assert.equal(r.raw.toString(), 'dos');
    assert.equal(s.state.list, 2);
  } finally { s.close(); }
});

test('compresión: brotli o gzip según Accept-Encoding, sin él va plano, y la versión comprimida se reutiliza', async () => {
  const s = build({ 'a.css': { type: 'text/css', body: BIG_TEXT } });
  try {
    const br = await s.call('/a.css', { 'accept-encoding': 'gzip, br' });
    assert.equal(br.headers['content-encoding'], 'br');
    assert.equal(zlib.brotliDecompressSync(br.raw).toString(), BIG_TEXT);
    assert.equal(br.headers.vary, 'Accept-Encoding');
    const gz = await s.call('/a.css', { 'accept-encoding': 'gzip' });
    assert.equal(zlib.gunzipSync(gz.raw).toString(), BIG_TEXT);
    const plain = await s.call('/a.css');
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(plain.raw.toString(), BIG_TEXT);
    assert.equal(s.state.text, 1);
    assert.ok(br.raw.length < BIG_TEXT.length / 5);
  } finally { s.close(); }
});

test('un archivo de más de 400 KB no entra a la caché ni se comprime: se lee cada vez', async () => {
  const big = 'x'.repeat(401 * 1024);
  const s = build({ 'big.js': { type: 'text/javascript', body: big } });
  try {
    const r = await s.call('/big.js', { 'accept-encoding': 'br' });
    await s.call('/big.js');
    assert.equal(r.headers['content-encoding'], undefined);
    assert.equal(s.state.text, 2);
  } finally { s.close(); }
});
