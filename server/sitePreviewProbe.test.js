import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createSitePreview, newToken } from './sitePreview.js';
import { injectProbe, PROBE_SCRIPT, PROBE_MARK, PROBE_VERSION } from './sitePreviewProbe.js';

const count = (s) => s.split(PROBE_MARK).length - 1;

test('la sonda se inserta una vez, al inicio de <head>', () => {
  const out = injectProbe('<!doctype html><html lang="es"><head data-x="1"><title>t</title></head><body></body></html>');
  assert.equal(count(out), 1);
  assert.match(out, /<head data-x="1"><script data-wyrd-probe>/);
  assert.equal(injectProbe(out), out);   // no duplica
});

test('documentos sin <head>: tras <html>, tras el doctype, o al principio', () => {
  assert.match(injectProbe('<html><body>x</body></html>'), /^<html><script data-wyrd-probe>/);
  assert.match(injectProbe('<!DOCTYPE html><p>x</p>'), /^<!DOCTYPE html><script data-wyrd-probe>/);
  assert.match(injectProbe('<p>x</p>'), /^<script data-wyrd-probe>.*<\/script><p>x<\/p>$/s);
  assert.doesNotMatch(injectProbe('<header>a</header>'), /<header><script/);   // <header> no es <head>
});

test('lo que no es texto queda intacto y el script es JavaScript válido', () => {
  assert.equal(injectProbe(undefined), undefined);
  assert.doesNotThrow(() => new Function(PROBE_SCRIPT));
  assert.ok(!PROBE_SCRIPT.includes('</script'));
  assert.ok(!/eval\(|new Function|localStorage|document\.cookie/.test(PROBE_SCRIPT));
});

async function start(probe) {
  const TOKEN = newToken();
  const site = {
    'index.html': { content_type: 'text/html', stored_in: 'files', body: Buffer.from('<html><head></head><body>hola</body></html>') },
    'app.js': { content_type: 'text/javascript', stored_in: 'files', body: Buffer.from('console.log(1)') },
    'big.html': { content_type: 'text/html', stored_in: 'bucket', body: Buffer.from('<html><head></head></html>') },
  };
  const makeSource = () => ({
    stat: async (p) => (site[p] ? { size_bytes: site[p].body.length, content_type: site[p].content_type, stored_in: site[p].stored_in, created_at: '2026-11-10T12:00:00.000Z' } : null),
    openText: async (p) => site[p]?.body ?? null,
    openObject: async () => null,
  });
  const sp = createSitePreview({ env: { PREVIEW_HOST: 'preview.test', APP_URL: 'https://app.wyrd.test' }, log: () => {}, resolveTarget: async () => ({ projectId: 'p1', versionId: null, kind: 'preview' }), makeSource, probe });
  const app = express();
  app.use(sp.middleware);
  const server = http.createServer(app).listen(0);
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    http.get({ port: server.address().port, path, headers: { host: `${TOKEN}.preview.test`, 'x-forwarded-proto': 'https', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d }));
    }).on('error', reject);
  });
  return { get, close: () => server.close() };
}

test('bandera encendida: solo el HTML de la vista previa lleva sonda; JS y HTML del almacén no', async () => {
  const w = await start(() => true);
  try {
    const html = await w.get('/');
    assert.equal(count(html.body), 1);
    assert.equal(html.headers['content-length'], String(Buffer.byteLength(html.body)));
    assert.equal(count((await w.get('/app.js')).body), 0);
    assert.equal(count((await w.get('/big.html')).body), 0);
    assert.match(html.headers['content-security-policy'], /^sandbox /);   // el aislamiento no cambia
  } finally { w.close(); }
});

test('bandera apagada: ni rastro de la sonda', async () => {
  const w = await start(() => false);
  try { assert.equal((await w.get('/')).body, '<html><head></head><body>hola</body></html>'); } finally { w.close(); }
});

test('la etiqueta de caché cambia con la sonda: un navegador con la página vieja no recibe 304', async () => {
  const on = await start(() => true);
  const off = await start(() => false);
  try {
    const a = (await on.get('/')).headers.etag;
    const b = (await off.get('/')).headers.etag;
    assert.notEqual(a, b);
    assert.equal((await off.get('/', { 'if-none-match': a })).status, 200);
  } finally { on.close(); off.close(); }
});

test('la etiqueta de caché lleva la huella de la sonda: una sonda nueva nunca recibe un 304 de la vieja', async () => {
  assert.match(PROBE_VERSION, /^[0-9a-f]{8}$/);
  const w = await start(() => true);
  try {
    const etag = (await w.get('/')).headers.etag;
    assert.ok(etag.endsWith(`-p${PROBE_VERSION}"`), etag);
    assert.equal((await w.get('/', { 'if-none-match': etag })).status, 304);                       // misma sonda: sí
    assert.equal((await w.get('/', { 'if-none-match': etag.replace(PROBE_VERSION, 'deadbeef') })).status, 200);   // sonda vieja: no
    assert.equal((await w.get('/', { 'if-none-match': etag.replace(`-p${PROBE_VERSION}`, '-p') })).status, 200);   // la etiqueta de antes de este arreglo
  } finally { w.close(); }
});
