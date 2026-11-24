import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withSpaFallback, SPA_VERCEL_JSON, SPA_404_HTML } from './spaFallback.js';

const INDEX = '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>';

test('capa 1: toda ruta cae en index.html (los archivos reales se sirven antes)', () => {
  const out = withSpaFallback({ 'index.html': INDEX });
  assert.deepEqual(JSON.parse(out['vercel.json']), { rewrites: [{ source: '/(.*)', destination: '/index.html' }] });
  assert.ok(SPA_VERCEL_JSON.endsWith('\n'));
});

test('capa 2: 404.html en public/ y script de restauración en index.html', () => {
  const out = withSpaFallback({ 'index.html': INDEX });
  assert.equal(out['public/404.html'], SPA_404_HTML);
  assert.match(out['index.html'], /__spa=.*<\/head>/s);
  assert.equal(withSpaFallback(out)['index.html'], out['index.html'], 'idempotente');
});

test('lo que el proyecto ya trae no se pisa', () => {
  const mine = { 'vercel.json': '{"cleanUrls":true}', 'public/404.html': '<p>mi 404</p>', 'index.html': INDEX };
  const out = withSpaFallback(mine);
  assert.equal(out['vercel.json'], mine['vercel.json']);
  assert.equal(out['public/404.html'], mine['public/404.html']);
});

test('el viaje completo: 404.html reenvía a /?__spa=… y el script de index.html restaura la ruta', () => {
  let target = '';
  const go = (loc) => vm.runInNewContext(SPA_404_HTML.match(/<script>([\s\S]*?)<\/script>/)[1], { location: { ...loc, replace: (u) => { target = u; } } });
  go({ origin: 'https://s.vercel.app', pathname: '/cliente/mis-reservas', search: '?a=1', hash: '#x' });
  assert.equal(target, 'https://s.vercel.app/?__spa=' + encodeURIComponent('/cliente/mis-reservas?a=1#x'));
  const restore = withSpaFallback({ 'index.html': INDEX })['index.html'].match(/<script>([\s\S]*?)<\/script>/)[1];
  let url = '';
  vm.runInNewContext(restore, { location: { search: '?__spa=' + encodeURIComponent('/cliente/mis-reservas?a=1#x') }, history: { replaceState: (_s, _t, u) => { url = u; } } });
  assert.equal(url, '/cliente/mis-reservas?a=1#x');
  url = '';
  vm.runInNewContext(restore, { location: { search: '?utm=1' }, history: { replaceState: (_s, _t, u) => { url = u; } } });
  assert.equal(url, '', 'sin __spa no toca nada');
});

test('la publicación lo usa', () => {
  const src = readFileSync(new URL('./routes/deploy.js', import.meta.url), 'utf8');
  assert.match(src, /withSpaFallback\(/);
});
