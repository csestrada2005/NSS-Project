// B5, segunda parte: sitios de varias páginas (mapa del sitio, search_files, create_file, página abierta, pruebas con `page`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import {
  registerStaticEdit, createWorkspace, internalLinks, siteMap, resolvePage, validateChecks, LOOP_LIMITS, NEW_FILE_LIMITS, SEARCH_LIMITS, MSG,
} from './staticEdit.js';
import { rep, view, fin, call, turn } from './staticEditKit.js';

const page = (title, extra = '') => `<!doctype html><html><head><title>${title}</title></head><body><nav><a href="index.html">Inicio</a> <a href="contacto.html">Contacto</a></nav><p>${extra}</p><footer>Tel 555-1234</footer></body></html>`;
const SITE = { 'index.html': page('Inicio', 'Bienvenido'), 'contacto.html': page('Contacto', 'Escríbenos'), 'css/a.css': 'body{margin:0}' };

// ---- Piezas puras ----
test('internalLinks: relativos resueltos desde la carpeta de la página; sin externos, anclas, mailto ni protocolo relativo', () => {
  const html = '<a href="b.html">x</a><a href="../c.html?x=1#y">x</a><a href="/d.html">x</a><a href=\'sub/\'>x</a><a href="#top">x</a><a href="https://e.com/f.html">x</a><a href="mailto:a@b.c">x</a><a href="//cdn.x/y">x</a><a href="b.html">dup</a>';
  assert.deepEqual(internalLinks(html, 'a/p.html'), ['a/b.html', 'c.html', 'd.html', 'a/sub/index.html']);
  assert.deepEqual(internalLinks('<a href="x.html">', 'i.html'), ['x.html']);
  assert.equal(internalLinks(Array.from({ length: 50 }, (_, i) => `<a href="p${i}.html">`).join(''), 'i.html').length, 30);
});

test('siteMap: ruta, tamaño y líneas; de cada .html su título y enlaces; y el resto de archivos del sitio', () => {
  const texts = new Map(Object.entries(SITE));
  const map = siteMap(texts, [{ path: 'index.html' }, { path: 'contacto.html' }, { path: 'css/a.css' }, { path: 'img/logo.png' }, { path: 'vendor/x.js' }]);
  assert.match(map, /- css\/a\.css \(14 bytes, 1 lines\)/);
  assert.match(map, /- index\.html \(\d+ bytes, 1 lines\)\n    title: "Inicio"; links: index\.html, contacto\.html/);
  assert.match(map, /OTHER SITE FILES[^\n]*img\/logo\.png, vendor\/x\.js/);
  assert.doesNotMatch(map, /Bienvenido/);   // el contenido NO va en el mapa
});

test('resolvePage: la ruta de la vista previa → un .html editable, o null', () => {
  const h = ['index.html', 'contacto.html', 'tienda/index.html', 'tienda/juul.html'];
  assert.equal(resolvePage('/', h), 'index.html');
  assert.equal(resolvePage('/contacto.html', h), 'contacto.html');
  assert.equal(resolvePage('/tienda/', h), 'tienda/index.html');
  assert.equal(resolvePage('/tienda', h), 'tienda/index.html');
  assert.equal(resolvePage('/tienda/juul.html?x=1#a', h), 'tienda/juul.html');
  for (const bad of ['/nada.html', '/%E0%A4%A', undefined, 5, 'x'.repeat(400)]) assert.equal(resolvePage(bad, h), null);
});

test('validateChecks: `page` debe ser un .html del sitio; se normaliza la barra inicial', () => {
  const pages = ['index.html', 'contacto.html'];
  const ck = { type: 'click', selector: '#a' };
  assert.deepEqual(validateChecks([{ ...ck, page: '/contacto.html' }, ck], pages).checks, [{ ...ck, page: 'contacto.html' }, ck]);
  assert.match(validateChecks([{ ...ck, page: 'otra.html' }], pages).errors[0], /"page" must be the path/);
  assert.match(validateChecks([{ ...ck, page: 5 }], pages).errors[0], /"page"/);
});

// ---- search_files ----
test('search_files: texto literal sin distinguir mayúsculas, ruta:línea, tope de 30 y copia de trabajo', () => {
  const ws = createWorkspace(new Map(Object.entries(SITE)));
  const r = ws.search('tel 555');
  assert.equal(r.ok, true);
  assert.match(r.text, /^2 matches:\nindex\.html:1: .*Tel 555-1234/);
  assert.match(r.text, /contacto\.html:1: /);
  ws.replace('index.html', 'Tel 555-1234', 'Tel 999');
  assert.match(ws.search('555').text, /^1 match:\ncontacto\.html/);
  assert.match(ws.search('no existe').text, /No matches/);
  assert.match(ws.search('.*').text, /No matches/);                       // no es una expresión regular
  assert.equal(ws.search('').ok, false);
  assert.equal(ws.search('x'.repeat(SEARCH_LIMITS.query + 1)).ok, false);
  const many = createWorkspace(new Map([['a.txt.js', Array.from({ length: 45 }, () => 'hola').join('\n')]]));
  const m = many.search('hola').text;
  assert.match(m, /^45 matches:/);
  assert.equal(m.split('\n').filter((l) => l.startsWith('a.txt.js:')).length, 30);
  assert.match(m, /15 more/);
});

// ---- create_file ----
test('create_file: reglas de ruta, extensión, existentes (sin importar mayúsculas), tamaño, cantidad y topes del sitio', () => {
  const ws = createWorkspace(new Map(Object.entries(SITE)), { taken: ['img/logo.png', 'index.html', 'contacto.html', 'css/a.css'], files: 4, bytes: 1000 });
  const no = (p, c = '<p>x</p>') => ws.create(p, c);
  assert.equal(no('faq.html').ok, true);
  assert.match(no('FAQ.html').text, /already exists/);                      // mismo archivo con otras mayúsculas
  assert.match(no('index.html').text, /already exists/);
  assert.match(no('img/logo.png').text, /already exists/);                  // existe, aunque no sea editable
  for (const p of ['a.md', 'a.png', 'a.mjs', 'vendor/x.js', 'wyrd/x.js', 'js/lib/x.js', 'a.min.js', '../x.html', '/x.html', 'a\\b.html', '.oculto.html']) assert.equal(no(p).ok, false, p);
  assert.match(no('vacio.html', '  ').text, /whole text/);
  assert.match(no('grande.html', 'x'.repeat(NEW_FILE_LIMITS.bytes + 1)).text, /200 KB/);
  assert.equal(no('b.css').ok, true);
  assert.equal(no('c.js', 'var a = 1;').ok, true);
  assert.match(no('d.json', '{}').text, /at most 3 new files/);
  assert.deepEqual([...ws.created], ['faq.html', 'b.css', 'c.js']);
  assert.deepEqual([...ws.changed().keys()], ['faq.html', 'b.css', 'c.js']);
  const full = createWorkspace(new Map(), { taken: [], files: 3000, bytes: 0 });
  assert.match(full.create('a.html', 'x').text, /3000 files/);
  const heavy = createWorkspace(new Map(), { taken: [], files: 1, bytes: 80 * 1024 * 1024 });
  assert.match(heavy.create('a.html', 'x').text, /80 MB/);
  // un archivo nuevo se puede seguir editando y leyendo
  assert.equal(ws.replace('faq.html', '<p>x</p>', '<p>y</p>').ok, true);
  assert.match(ws.view('faq.html', 1, 1).text, /<p>y<\/p>/);
});

// ---- Endpoint ----
async function start({ files = SITE, replies = [], failWrite = 0, site = [], dbReady = null, checks = false, failAdd = false, failRemove = false } = {}) {
  const s = { files: new Map(Object.entries(files)), sizes: new Map(), writes: 0, calls: [], replies: [...replies], extra: [...site], index: new Map(), removed: [], logs: [] };
  const repo = {
    async getProject(id) { return id === 'p1' ? { id, user_id: 'u1', kind: 'static' } : null; },
    async listSiteFiles() { return [...[...s.files.keys()].filter((p) => !s.index.has(p)).map((path) => ({ path, size_bytes: Buffer.byteLength(s.files.get(path)), stored_in: 'files' })), ...s.extra]; },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.files.has(p)).map((p) => [p, s.files.get(p)])); },
    async writeTexts(_p, map) { s.writes++; if (s.writes <= failWrite) throw new Error('boom'); for (const [k, v] of map) s.files.set(k, v); },
    async addSiteFile(row) { if (failAdd) throw new Error('index boom'); s.index.set(row.path, row); },
    async removeText(_p, paths) { if (failRemove && paths.some((p) => s.files.get(p) === '{}')) throw new Error('remove boom'); paths.forEach((p) => s.files.delete(p)); s.removed.push(...paths); },
    async removeSiteFilesByPath(_p, paths) { paths.forEach((p) => s.index.delete(p)); },
    async setSizes(_p, list) { list.forEach(({ path, size }) => s.sizes.set(path, size)); },
    async recentChat() { return []; },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = 'u1'; next(); });
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => true, transform, log: (l) => s.logs.push(l), requireOwner: async () => true, checks: () => checks,
    ...(dbReady === null ? {} : { db: { on: () => true, ready: async () => dbReady, schema: async () => [], accountsOn: async () => false } }),
    callModel: async (req) => { s.calls.push(req); return { content: s.replies.shift() ?? [], usage: { input_tokens: 1, output_tokens: 1 } }; },
    accumulate: () => {},
  });
  const server = http.createServer(app).listen(0);
  const send = (message = 'cambia el teléfono', body = {}) => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method: 'POST', path: '/api/projects/p1/static-edit', headers: { 'content-type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d) }));
    });
    rq.on('error', reject); rq.end(JSON.stringify({ message, ...body }));
  });
  return { s, send, close: () => server.close() };
}
const sys1 = (c) => c.system[1].text;

test('cambio repetido: search_files y un replace por página; el resumen lo dice', async () => {
  const w = await start({ replies: [
    turn(call('search_files', { query: 'Tel 555-1234' })),
    turn(rep('index.html', 'Tel 555-1234', 'Tel 999-0000'), rep('contacto.html', 'Tel 555-1234', 'Tel 999-0000'), fin('Cambié el teléfono en 2 páginas.')),
  ] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.summary, r.body.changed], [200, 'Cambié el teléfono en 2 páginas.', ['index.html', 'contacto.html']]);
    assert.match(JSON.stringify(w.s.calls[1].messages.at(-1).content), /2 matches/);
    assert.match(w.s.files.get('contacto.html'), /999-0000/);
  } finally { w.close(); }
});

test('página nueva: create_file + enlace en el menú de todas; se guarda en forge_files y en el índice, y vuelve en changed', async () => {
  const faq = page('Preguntas', 'FAQ');
  const w = await start({ replies: [turn(
    call('create_file', { path: 'faq.html', content: faq }),
    rep('index.html', '<a href="contacto.html">Contacto</a>', '<a href="contacto.html">Contacto</a> <a href="faq.html">FAQ</a>'),
    rep('contacto.html', '<a href="contacto.html">Contacto</a>', '<a href="contacto.html">Contacto</a> <a href="faq.html">FAQ</a>'),
    fin('Agregué la página de preguntas.'),
  )] });
  try {
    const r = await w.send('agrega una página de preguntas frecuentes');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.changed.sort(), ['contacto.html', 'faq.html', 'index.html']);
    assert.equal(w.s.files.get('faq.html'), faq);
    assert.deepEqual([...w.s.index.values()].map((x) => [x.path, x.stored_in, x.content_type, x.size_bytes]), [['faq.html', 'files', 'text/html', Buffer.byteLength(faq)]]);
    assert.equal(w.s.sizes.has('faq.html'), false);                          // el tamaño del nuevo ya va en su fila
    assert.match(w.s.files.get('index.html'), /faq\.html/);
  } finally { w.close(); }
});

test('si algo falla al guardar, el archivo nuevo NO queda (ni en forge_files ni en el índice) y los existentes vuelven', async () => {
  const mk = () => turn(call('create_file', { path: 'faq.html', content: page('FAQ') }), rep('index.html', 'Bienvenido', 'Hola'), fin('ok'));
  const a = await start({ replies: [mk()], failAdd: true });
  const b = await start({ replies: [mk()], failWrite: 1 });
  try {
    for (const w of [a, b]) {
      const r = await w.send();
      assert.equal(r.status, 500);
      assert.equal(w.s.files.has('faq.html'), false);
      assert.equal(w.s.index.size, 0);
      assert.equal(w.s.files.get('index.html'), SITE['index.html']);
    }
    assert.deepEqual(a.s.removed, ['faq.html']);
  } finally { a.close(); b.close(); }
});

test('finish revisa también los archivos nuevos (sintaxis) y nada se guarda hasta corregirlos', async () => {
  const w = await start({ replies: [
    turn(call('create_file', { path: 'js/x.js', content: 'let a = (' }), fin('mal')),
    turn(rep('js/x.js', 'let a = (', 'let a = 1;'), fin('bien')),
  ] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.match(JSON.stringify(w.s.calls[1].messages.at(-1).content), /js\/x\.js: syntax error/);
    assert.equal(w.s.files.get('js/x.js'), 'let a = 1;');
  } finally { w.close(); }
});

test('con la base conectada, un .html nuevo recibe las etiquetas data-wyrd-db (una vez); sin base, no', async () => {
  const withDb = await start({ dbReady: true, replies: [turn(call('create_file', { path: 'faq.html', content: page('FAQ') }), fin('ok'))] });
  const noDb = await start({ dbReady: false, replies: [turn(call('create_file', { path: 'faq.html', content: page('FAQ') }), fin('ok'))] });
  const already = await start({ dbReady: true, replies: [turn(call('create_file', { path: 'faq.html', content: page('FAQ').replace('</head>', '<script src="wyrd/db.js" data-wyrd-db></script></head>') }), fin('ok'))] });
  try {
    await withDb.send(); await noDb.send(); await already.send();
    assert.equal((withDb.s.files.get('faq.html').match(/data-wyrd-db/g) ?? []).length, 3);
    assert.match(withDb.s.files.get('faq.html'), /<script src="vendor\/supabase\.js" data-wyrd-db>/);
    assert.equal(noDb.s.files.get('faq.html').includes('data-wyrd-db'), false);
    assert.equal((already.s.files.get('faq.html').match(/data-wyrd-db/g) ?? []).length, 1);
  } finally { withDb.close(); noDb.close(); already.close(); }
});

// ---- Sitios grandes ----
const bigSite = () => ({ 'index.html': page('Inicio', 'Bienvenido'), 'contacto.html': page('Contacto'), 'js/app.js': `var datos = "${'x'.repeat(130 * 1024)}";\nvar fin = 1;` });

test('sitio grande (más de 120 KB): el modelo recibe SOLO el mapa, lee con herramientas y los topes suben a 60 llamadas y 20 turnos', async () => {
  const w = await start({ files: bigSite(), site: [{ path: 'img/logo.png', size_bytes: 10, stored_in: 'bucket' }], replies: [
    turn(view('js/app.js', 2, 2)),
    turn(rep('js/app.js', 'var fin = 1;', 'var fin = 2;'), fin('Listo.')),
  ] });
  try {
    const r = await w.send('cambia fin');
    assert.equal(r.status, 200);
    const t = sys1(w.s.calls[0]);
    assert.match(t, /^SITE MAP/);
    assert.match(t, /- js\/app\.js \(\d+ bytes, 2 lines\)/);
    assert.match(t, /title: "Inicio"; links: index\.html, contacto\.html/);
    assert.match(t, /img\/logo\.png/);
    assert.ok(t.length < 3000);                                              // sin el contenido de los archivos
    assert.ok(w.s.calls[0].system[1].cache_control);
    assert.equal(w.s.calls[1].system[1].text, t);                            // el mapa no cambia durante el ciclo
    assert.match(w.s.files.get('js/app.js'), /var fin = 2;/);
  } finally { w.close(); }
  assert.deepEqual([LOOP_LIMITS.big.tools, LOOP_LIMITS.big.turns, LOOP_LIMITS.ms], [60, 20, 150000]);
  const many = (n) => Array.from({ length: n }, () => view('js/app.js', 2, 2));
  const ok = await start({ files: bigSite(), replies: [turn(...many(50)), turn(fin('listo'))] });          // 50 llamadas: en un sitio chico serían rechazadas
  const tooMany = await start({ files: bigSite(), replies: [turn(...many(61))] });
  const turns = await start({ files: bigSite(), replies: Array.from({ length: 25 }, () => turn(view('js/app.js', 2, 2))) });
  const small = await start({ replies: [turn(...Array.from({ length: 41 }, () => view('index.html', 1, 1)))] });
  try {
    assert.equal((await ok.send()).status, 200);
    for (const [w, n] of [[tooMany, 1], [turns, 20], [small, 1]]) {
      const r = await w.send();
      assert.deepEqual([r.status, r.body.error], [422, MSG.tooBig]);
      assert.equal(w.s.calls.length, n);
    }
  } finally { [ok, tooMany, turns, small].forEach((w) => w.close()); }
});

test('el sitio chico (hasta 120 KB) sigue recibiendo los archivos completos', async () => {
  const w = await start({ site: [{ path: 'img/logo.png', size_bytes: 10, stored_in: 'bucket' }], replies: [turn(fin('nada'))] });
  try {
    await w.send();
    assert.match(sys1(w.s.calls[0]), /^SITE FILES:[\s\S]*=== contacto\.html ===[\s\S]*Escríbenos[\s\S]*OTHER SITE FILES[^\n]*img\/logo\.png/);
  } finally { w.close(); }
});

// ---- Página abierta y pruebas por página ----
test('currentPage: el modelo sabe qué página está abierta (solo en sitios de varias páginas y solo si existe)', async () => {
  const w = await start({ replies: [turn(fin('a')), turn(fin('b')), turn(fin('c')), turn(fin('d'))] });
  const one = await start({ files: { 'index.html': page('Solo') }, replies: [turn(fin('x'))] });
  try {
    await w.send('cambia el título', { currentPage: '/contacto.html' });
    assert.match(w.s.calls[0].messages.at(-1).content, /^cambia el título\n\nThe user has this page open in the preview: contacto\.html\. "This page" in the request means contacto\.html\.$/);
    await w.send('cambia el título', { currentPage: '/' });
    assert.match(w.s.calls[1].messages.at(-1).content, /open in the preview: index\.html/);
    await w.send('cambia el título', { currentPage: '/nada.html' });
    await w.send('cambia el título');
    assert.equal(w.s.calls[2].messages.at(-1).content, 'cambia el título');
    assert.equal(w.s.calls[3].messages.at(-1).content, 'cambia el título');
    await one.send('cambia el título', { currentPage: '/' });
    assert.equal(one.s.calls[0].messages.at(-1).content, 'cambia el título');
  } finally { w.close(); one.close(); }
});

test('set_checks con `page`: se valida contra las páginas del sitio (incluida una creada en el mismo retoque) y vuelve en checks', async () => {
  const ck = { type: 'expectVisible', selector: 'footer' };
  const w = await start({ checks: true, replies: [turn(
    call('create_file', { path: 'faq.html', content: page('FAQ') }),
    call('set_checks', { checks: [{ ...ck, page: 'otra.html' }] }),
  ), turn(call('set_checks', { checks: [{ ...ck, page: '/contacto.html' }, { ...ck, page: 'faq.html' }, ck] }), fin('Listo.'))] });
  try {
    const r = await w.send('agrega faq');
    assert.equal(r.status, 200);
    assert.match(JSON.stringify(w.s.calls[1].messages.at(-1).content), /page.{1,3} must be the path/);
    assert.deepEqual(r.body.checks, [{ ...ck, page: 'contacto.html' }, { ...ck, page: 'faq.html' }, ck]);
  } finally { w.close(); }
});

// ---- C2: delete_file y borradores ----
test('C2 create_file: nunca borradores (.tmp, .bak, copias); remove: solo existentes, nunca index.html ni lo creado en el retoque', () => {
  const ws = createWorkspace(new Map([...Object.entries(SITE), ['sitemap.xml.tmp.json', '{}']]));
  for (const p of ['sitemap.xml.tmp.json.x.json', 'a.tmp.html', 'b.bak.css', 'c.orig.js', 'copia-index.html', 'x/copy_a.html']) assert.match(ws.create(p, 'x').text, /draft|already exists/);
  assert.equal(ws.create('templos.html', 'x').ok, true);                          // «tmp» dentro de una palabra no cuenta
  assert.match(ws.remove('templos.html').text, /created in this task/);
  assert.match(ws.remove('index.html').text, /home page/);
  assert.match(ws.remove('nada.html').text, /not editable/);
  assert.equal(ws.remove('sitemap.xml.tmp.json').ok, true);
  assert.deepEqual([...ws.deleted], ['sitemap.xml.tmp.json']);
  assert.equal(ws.changed().has('sitemap.xml.tmp.json'), false);
});

test('C2 delete_file: al aceptar sale del índice y de forge_files, y vuelve en changed y deleted', async () => {
  const w = await start({ files: { ...SITE, 'sitemap.xml.tmp.json': '{"a":1}' }, replies: [turn(call('delete_file', { path: 'sitemap.xml.tmp.json', doing: 'Borrando' }), fin('Borré el archivo.'))] });
  try {
    const r = await w.send('borra sitemap.xml.tmp.json');
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.changed, r.body.deleted], [['sitemap.xml.tmp.json'], ['sitemap.xml.tmp.json']]);
    assert.equal(w.s.files.has('sitemap.xml.tmp.json'), false);
    assert.deepEqual(w.s.removed, ['sitemap.xml.tmp.json']);
    assert.equal(w.s.files.get('index.html'), SITE['index.html']);
  } finally { w.close(); }
});

test('C2 delete_file: finish se rechaza mientras otro archivo lo nombra; quitado el enlace, sí', async () => {
  const w = await start({ replies: [
    turn(call('delete_file', { path: 'contacto.html', doing: 'Borrando' }), fin('ok')),
    turn(rep('index.html', ' <a href="contacto.html">Contacto</a>', ''), fin('Borré contacto.')),
  ] });
  try {
    const r = await w.send('borra la página de contacto');
    assert.equal(r.status, 200);
    assert.match(JSON.stringify(w.s.calls[1].messages.at(-1).content), /contacto\.html is still named in index\.html:/);
    assert.equal(w.s.files.has('contacto.html'), false);
  } finally { w.close(); }
});

test('C2 delete_file: si el guardado falla después de sacarlo del índice, vuelve (texto e índice); si falla antes, no se toca', async () => {
  const mk = () => turn(call('delete_file', { path: 'sitemap.xml.tmp.json', doing: 'Borrando' }), rep('index.html', 'Bienvenido', 'Hola'), fin('ok'));
  const a = await start({ files: { ...SITE, 'sitemap.xml.tmp.json': '{}' }, replies: [mk()], failWrite: 1 });
  const b = await start({ files: { ...SITE, 'sitemap.xml.tmp.json': '{}' }, replies: [mk()], failRemove: true });
  try {
    for (const w of [a, b]) {
      assert.equal((await w.send()).status, 500);
      assert.equal(w.s.files.get('sitemap.xml.tmp.json'), '{}');
      assert.equal(w.s.files.get('index.html'), SITE['index.html']);
    }
    assert.equal(a.s.index.has('sitemap.xml.tmp.json'), false);                 // nunca salió del índice: no se da de alta otra vez
    assert.equal(b.s.index.get('sitemap.xml.tmp.json')?.stored_in, 'files');    // salió y volvió
  } finally { a.close(); b.close(); }
});
