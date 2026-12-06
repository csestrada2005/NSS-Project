import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { findIcon, setIconTag, relFrom, registerStaticIcon } from './staticIcon.js';

test('findIcon: etiqueta del sitio (relativa, con carpeta, afuera), favicon.ico por defecto, sin ícono', () => {
  assert.deepEqual(findIcon('<head><link rel="icon" href="img/i.png?v=2"></head>', 'index.html', []), { path: 'img/i.png' });
  assert.deepEqual(findIcon("<link href='../fav.svg' rel='shortcut icon'>", 'blog/a.html', []), { path: 'fav.svg' });
  assert.deepEqual(findIcon('<link rel="icon" href="https://cdn.x/i.png">', 'index.html', []), { url: 'https://cdn.x/i.png' });
  assert.deepEqual(findIcon('<link rel="apple-touch-icon" href="a.png">', 'index.html', ['favicon.ico']), { path: 'favicon.ico' });
  assert.equal(findIcon('<head></head>', 'index.html', []), null);
});

test('setIconTag: quita las viejas, deja una sola y apunta bien desde una carpeta; apple-touch-icon se queda', () => {
  const html = '<html><head><meta charset="utf-8"><link rel="icon" href="old.png"><link rel="apple-touch-icon" href="t.png"></head></html>';
  const out = setIconTag(html, 'index.html', 'assets/favicon-a.png');
  assert.equal((out.match(/rel="icon"/g) ?? []).length, 1);
  assert.match(out, /<head>\n {2}<link rel="icon" href="assets\/favicon-a\.png">/);
  assert.doesNotMatch(out, /old\.png/);
  assert.match(out, /apple-touch-icon/);
  assert.equal(relFrom('a/b/p.html', 'assets/x.png'), '../../assets/x.png');
  assert.match(setIconTag('<head></head>', 'blog/p.html', 'assets/x.png'), /href="\.\.\/assets\/x\.png"/);
});

function harness({ kind = 'static', files = {}, bins = {} } = {}) {
  const s = { files: { ...files }, bins: { ...bins }, rows: Object.keys({ ...files, ...bins }).map((p) => ({ path: p, stored_in: p in bins ? 'bucket' : 'files' })) };
  const repo = {
    getProject: async () => ({ id: 'p1', kind }),
    listSiteFiles: async () => s.rows,
    readTexts: async (_, paths) => new Map(paths.filter((p) => p in s.files).map((p) => [p, s.files[p]])),
    writeTexts: async (_, map) => { for (const [p, c] of map) s.files[p] = c; },
    setSizes: async () => {},
    readBinary: async (_, p) => s.bins[p] ?? null,
    putBinary: async (_, p, b) => { s.bins[p] = b; },
    removeBinary: async () => {},
    addSiteFile: async (row) => { s.rows.push(row); },
  };
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const busy = new Set();
  registerStaticIcon(app, { repo: () => repo, requireOwner: async () => true, busy });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/projects/p1/site-icon`;
  return { s, busy, base, close: () => server.close() };
}

test('rutas: lee el ícono del sitio, da sus bytes, lo cambia en TODAS las páginas y respeta el candado', async () => {
  const h = harness({ files: { 'index.html': '<head><link rel="icon" href="favicon.ico"></head>', 'blog/a.html': '<head></head>' }, bins: { 'favicon.ico': Buffer.from('ICO') } });
  try {
    assert.deepEqual(await (await fetch(h.base)).json(), { icon: { path: 'favicon.ico' } });
    const f = await fetch(`${h.base}/file`);
    assert.deepEqual([f.status, f.headers.get('content-type'), await f.text()], [200, 'image/x-icon', 'ICO']);
    const put = await (await fetch(h.base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'image/png', data: Buffer.from('PNG').toString('base64') }) })).json();
    assert.match(put.icon.path, /^assets\/favicon-[0-9a-f]{6}\.png$/);
    assert.equal(put.pages, 2);
    assert.match(h.s.files['index.html'], new RegExp(`href="${put.icon.path}"`));
    assert.match(h.s.files['blog/a.html'], new RegExp(`href="\\.\\./${put.icon.path}"`));
    assert.deepEqual(await (await fetch(h.base)).json(), { icon: { path: put.icon.path } });
    h.busy.add('p1');
    assert.equal((await fetch(h.base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'image/png', data: 'UE5H' }) })).status, 409);
  } finally { h.close(); }
});

test('rutas: sin ícono, ícono que falta, tipo raro, SVG con script, no importado', async () => {
  const h = harness({ files: { 'index.html': '<head><link rel="icon" href="no-esta.png"></head>' } });
  try {
    assert.deepEqual(await (await fetch(h.base)).json(), { icon: { path: 'no-esta.png', missing: true } });
    assert.equal((await fetch(`${h.base}/file`)).status, 404);
    const put = (body) => fetch(h.base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => [r.status, (await r.json()).code]);
    assert.deepEqual(await put({ type: 'image/gif', data: 'R0lG' }), [400, 'BAD_TYPE']);
    assert.deepEqual(await put({ type: 'image/svg+xml', data: Buffer.from('<svg><script>x</script></svg>').toString('base64') }), [400, 'UNSAFE_SVG']);
  } finally { h.close(); }
  const g = harness({ kind: 'generated', files: { 'index.html': '' } });
  try { assert.equal((await fetch(g.base)).status, 409); } finally { g.close(); }
  const e = harness({ files: { 'index.html': '<head></head>' } });
  try { assert.deepEqual(await (await fetch(e.base)).json(), { icon: null }); } finally { e.close(); }
});

test('findIcon: el ícono escrito dentro de la página cuenta como del sitio', () => {
  const html = `<head><link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E"></head>`;
  assert.deepEqual(findIcon(html, 'index.html', []), { data: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E' });
  assert.equal(findIcon('<link rel="icon" href="data:text/html,x">', 'index.html', []), null);
});

test('findIcon: comillas simples dentro de dobles (como Juul) no cortan el ícono', () => {
  const data = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect x='11'/%3E%3C/svg%3E";
  assert.deepEqual(findIcon(`<head><link rel="icon" href="${data}"></head>`, 'index.html', []), { data });
  assert.deepEqual(findIcon(`<link rel='icon' href='img/i.png'>`, 'index.html', []), { path: 'img/i.png' });
  assert.deepEqual(findIcon('<link rel=icon href=img/i.png>', 'index.html', []), { path: 'img/i.png' });
});
