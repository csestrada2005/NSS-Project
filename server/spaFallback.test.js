import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withSpaFallback, SPA_VERCEL_JSON } from './spaFallback.js';

test('toda ruta cae en index.html (los archivos reales se sirven antes)', () => {
  const out = withSpaFallback({ 'index.html': '<html/>' });
  assert.deepEqual(JSON.parse(out['vercel.json']), { rewrites: [{ source: '/(.*)', destination: '/index.html' }] });
  assert.equal(out['index.html'], '<html/>');
});

test('un vercel.json propio del proyecto no se pisa', () => {
  const mine = '{"cleanUrls":true}';
  assert.equal(withSpaFallback({ 'vercel.json': mine })['vercel.json'], mine);
});

test('la publicación lo usa', () => {
  const src = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(src, /withSpaFallback\(/);
  assert.ok(SPA_VERCEL_JSON.endsWith('\n'));
});
