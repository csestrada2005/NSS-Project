// CF1: el servidor de sitios (cloudflare/sitios-worker.js) con un R2 de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { resolvePath } from '../cloudflare/sitios-worker.js';

function r2(objects) {
  return { get: async (k) => (k in objects ? { json: async () => JSON.parse(objects[k]), body: objects[k] } : null) };
}
const files = { 'index.html': { h: 'h1', t: 'text/html' }, 'contacto.html': { h: 'h2', t: 'text/html' }, 'blog/index.html': { h: 'h3', t: 'text/html' }, '404.html': { h: 'h4', t: 'text/html' }, 'img/a.png': { h: 'h5', t: 'image/png' } };
const env = { SITES: r2({
  'hosts/uno.com.json': JSON.stringify({ projectId: 'p1' }),
  'hosts/www.uno.com.json': JSON.stringify({ redirect: 'https://uno.com' }),
  'sites/p1/manifest.json': JSON.stringify({ files }),
  'sites/p1/f/h1': 'INICIO', 'sites/p1/f/h2': 'CONTACTO', 'sites/p1/f/h3': 'BLOG', 'sites/p1/f/h4': 'NO ESTA', 'sites/p1/f/h5': 'PNG',
}) };
const get = (url, headers = {}, method = 'GET') => worker.fetch(new Request(url, { method, headers }), env);

test('resolvePath: exacto, .html, carpeta/index.html; nada de ..', () => {
  assert.equal(resolvePath(files, '/'), 'index.html');
  assert.equal(resolvePath(files, '/contacto'), 'contacto.html');
  assert.equal(resolvePath(files, '/contacto.html'), 'contacto.html');
  assert.equal(resolvePath(files, '/blog'), 'blog/index.html');
  assert.equal(resolvePath(files, '/blog/'), 'blog/index.html');
  assert.equal(resolvePath(files, '/../x'), null);
  assert.equal(resolvePath(files, '/%E0%A4%A'), null);
});

test('sirve el sitio del dominio pedido, 404 del sitio con código 404, www redirige, dominio ajeno 404', async () => {
  const home = await get('https://uno.com/');
  assert.equal(home.status, 200);
  assert.equal(await home.text(), 'INICIO');
  assert.equal(home.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await (await get('https://uno.com/contacto')).text(), 'CONTACTO');
  const missing = await get('https://uno.com/no-existe');
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), 'NO ESTA');
  const www = await get('https://www.uno.com/contacto?a=1');
  assert.equal(www.status, 308);
  assert.equal(www.headers.get('location'), 'https://uno.com/contacto?a=1');
  assert.equal((await get('https://otro.com/')).status, 404);
  assert.equal((await get('https://uno.com/', {}, 'POST')).status, 405);
});

test('ETag: misma huella → 304 sin cuerpo; HEAD sin cuerpo', async () => {
  const first = await get('https://uno.com/img/a.png');
  assert.equal(first.headers.get('etag'), 'W/"h5"');
  assert.equal(first.headers.get('content-type'), 'image/png', 'binarios sin charset');
  assert.equal((await get('https://uno.com/img/a.png', { 'if-none-match': 'W/"h5"' })).status, 304);
  assert.equal((await get('https://uno.com/img/a.png', { 'if-none-match': '"h5"' })).status, 304, 'también la forma fuerte');
  assert.equal((await get('https://uno.com/img/a.png', { 'if-none-match': 'W/"otra"' })).status, 200);
  const head = await get('https://uno.com/', {}, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
