import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import {
  registerStaticEdit, pickEditable, createWorkspace, similarLines, inlineScripts, syntaxErrors, MSG, EDIT_LIMITS, LOOP_LIMITS, cleanAssetName, planAssets, planPlaced, buildTools, systemPrompt, planDocs, isLockedPdf, straightQuotes, cleanChanges,
} from './staticEdit.js';
import { rep, view, fin, cannot, say, call, turn, lastResults } from './staticEditKit.js';

const HTML = '<html><body><p>Juul 600</p><script>const price = 600;</script></body></html>';

test('editables: vendor, lib, .min, .txt/.md y los del almacén quedan fuera', () => {
  const rows = [
    { path: 'index.html', stored_in: 'files' }, { path: 'css/a.css', stored_in: 'files' }, { path: 'vendor/three.js', stored_in: 'files' },
    { path: 'js/lib/x.js', stored_in: 'files' }, { path: 'a.min.js', stored_in: 'files' }, { path: 'notes.md', stored_in: 'files' },
    { path: 'r.txt', stored_in: 'files' }, { path: 'big.js', stored_in: 'bucket' }, { path: 'logo.svg', stored_in: 'files' },
    { path: 'robots.txt', stored_in: 'files' }, { path: 'sitemap.xml', stored_in: 'files' }, { path: 'blog/robots.txt', stored_in: 'files' },
  ];
  assert.deepEqual(pickEditable(rows), ['index.html', 'css/a.css', 'logo.svg', 'robots.txt', 'sitemap.xml']);
});

test('wyrd/ (config y ayudante de la base) queda fuera de los editables del chat', () => {
  const rows = [{ path: 'index.html', stored_in: 'files' }, { path: 'wyrd/config.js', stored_in: 'files' }, { path: 'wyrd/db.js', stored_in: 'files' }, { path: 'js/wyrd/x.js', stored_in: 'files' }, { path: 'wyrdness.js', stored_in: 'files' }];
  assert.deepEqual(pickEditable(rows), ['index.html', 'wyrdness.js']);
});

test('inlineScripts salta importmap, json, ld+json y src', () => {
  const html = '<script type="importmap">{}</script><script type="application/ld+json">{}</script><script src="a.js"></script><script type="module">import "x"</script><script>1</script>';
  assert.deepEqual(inlineScripts(html).map((s) => s.module), [true, false]);
});

// --- replace_in_file / view_file sobre la copia de trabajo ---
test('replace_in_file: aplicado (con número de línea) y la copia cambia, el original no', () => {
  const orig = new Map([['index.html', 'a\nJuul 600\nb']]);
  const ws = createWorkspace(orig);
  assert.deepEqual(ws.replace('index.html', 'Juul 600', 'Juul 700'), { ok: true, text: 'ok (line 2)' });
  assert.equal(ws.work.get('index.html'), 'a\nJuul 700\nb');
  assert.equal(orig.get('index.html'), 'a\nJuul 600\nb');
  assert.deepEqual([...ws.changed().keys()], ['index.html']);
  assert.equal(ws.replace('index.html', 'b', '$&$1').ok, true);          // el $ del texto nuevo no es especial
  assert.match(ws.work.get('index.html'), /\$&\$1$/);
});

test('replace_in_file: no encontrado devuelve hasta 3 líneas parecidas con su número', () => {
  const ws = createWorkspace(new Map([['a.css', 'body{}\n.boton-comprar { color: red; }\n.boton-comprar:hover { color: blue; }\n.otra { }']]));
  const r = ws.replace('a.css', '.boton-comprar { color: green; }', 'x');
  assert.equal(r.ok, false);
  assert.match(r.text, /^Not found in a\.css/);
  assert.match(r.text, /L2: \.boton-comprar \{ color: red; \}/);
  assert.ok(r.text.split('\n').filter((l) => /^L\d+:/.test(l)).length <= 3);
  assert.match(createWorkspace(new Map([['a.css', 'x']])).replace('a.css', 'zzzzzz qqqq', 'y').text, /No similar line/);
  assert.match(createWorkspace(new Map([['a.css', 'a  b']])).replace('a.css', 'a b', 'y').text, /different spacing/);
  assert.deepEqual(similarLines('hola', 'x'), []);
});

test('replace_in_file: repetido, vacío, idéntico, archivo protegido o inexistente', () => {
  const ws = createWorkspace(new Map([['index.html', 'x 600 x 600']]));
  assert.match(ws.replace('index.html', '600', '700').text, /appears 2 times/);
  assert.equal(ws.replace('index.html', '', 'x').ok, false);
  assert.match(ws.replace('index.html', 'x', 'x').text, /identical/);
  for (const p of ['vendor/three.js', 'wyrd/db.js', 'nuevo.html', undefined]) assert.match(ws.replace(p, 'a', 'b').text, /not editable/);
  assert.equal(ws.changed().size, 0);
});

test('replace_in_file: un archivo con CRLF acepta un `old` con saltos simples', () => {
  const ws = createWorkspace(new Map([['a.css', 'a{}\r\nb{}\r\n']]));
  assert.equal(ws.replace('a.css', 'a{}\nb{}', 'c{}\nd{}').ok, true);
  assert.equal(ws.work.get('a.css'), 'c{}\r\nd{}\r\n');
});

test('view_file: tramo con números, máximo 200 líneas, fuera de rango y protegido', () => {
  const ws = createWorkspace(new Map([['a.js', Array.from({ length: 500 }, (_, i) => `l${i + 1}`).join('\n')]]));
  const v = ws.view('a.js', 10, 12).text;
  assert.equal(v, 'a.js (lines 10-12 of 500)\n10: l10\n11: l11\n12: l12');
  assert.match(ws.view('a.js', 1, 500).text, /^a\.js \(lines 1-200 of 500\)/);
  assert.match(ws.view('a.js').text, /lines 1-200/);
  assert.match(ws.view('a.js', 900, 910).text, /only 500 lines/);
  assert.match(ws.view('vendor/x.js', 1, 2).text, /not editable/);
  ws.replace('a.js', 'l2\nl3', 'DOS\nl3');
  assert.match(ws.view('a.js', 2, 2).text, /2: DOS/);   // lee la copia de trabajo
});

test('syntaxErrors y herramientas: set de herramientas según lo que el sitio tiene', async () => {
  assert.equal((await syntaxErrors('a.js', 'let a = (', transform)).length, 1);
  const names = (o) => buildTools(o).map((t) => t.name);
  assert.deepEqual(names({}), ['view_file', 'search_files', 'replace_in_file', 'replace_everywhere', 'create_file', 'delete_file', 'recipe', 'note', 'cannot', 'answer', 'finish']);
  assert.deepEqual(names({ chatOnly: true, dbOn: true, aiOn: true }), ['view_file', 'search_files', 'answer']);   // UX3: Chat solo lee y contesta
  assert.deepEqual(names({ dbOn: true, aiOn: true, checksOn: true, testOn: true }), ['view_file', 'search_files', 'replace_in_file', 'replace_everywhere', 'create_file', 'delete_file', 'db_change', 'ai_function', 'ai_function_delete', 'set_checks', 'start_test', 'recipe', 'note', 'cannot', 'answer', 'finish']);
});

test('el prompt: una sola sección «When to use cannot» y nada del formato viejo', () => {
  for (const p of [systemPrompt(false), systemPrompt(true, { dbOn: true, dbReady: true, aiOn: true }), systemPrompt(false, { dbOn: true, dbReady: false })]) {
    assert.equal((p.match(/When to use cannot/g) ?? []).length, 1);
    assert.doesNotMatch(p, /SEARCH|REPLACE|FILE:|NO_PUEDO|DB_CHANGE|AI_FUNCTION|CHECKS:|SUMMARY|TEST:/);
    assert.match(p, /view_file/);
  }
  assert.match(systemPrompt(false), /did not attach/);
  assert.doesNotMatch(systemPrompt(true), /did not attach/);
});

// --- Endpoint con repo y modelo falsos ---
async function start({ enabled = true, kind = 'static', owner = 'u1', files = { 'index.html': HTML }, replies = [], failWrite = 0, chat = [], assets = [], site = [], published = null, tick = 0, secNotes = null, audit = null } = {}) {
  const s = { files: new Map(Object.entries(files)), sizes: new Map(), writes: 0, calls: [], acc: [], replies: [...replies], bin: new Map(), extra: [...site], t: 1000 };
  const repo = {
    async getProject(id) { return id === 'p1' ? { id, user_id: owner, kind } : null; },
    async listFilePaths() { return [...s.files.keys()]; },
    async listSiteFiles() { return [...[...s.files.keys()].filter((p) => !s.unindexed?.has(p)).map((path) => ({ path, size_bytes: s.sizes.get(path) ?? 1, stored_in: 'files' })), ...s.extra]; },
    // Almacén de assets del proyecto (sólo ESTE proyecto: la base real filtra por project_id) y almacén del sitio.
    async getAssets(_p, ids) { return assets.filter((a) => ids.includes(a.id) && (a.project_id ?? 'p1') === 'p1'); },
    async downloadAsset(row) { return Buffer.from(`bytes-de-${row.id}`); },
    async putBinary(_p, path, buf) { s.bin.set(path, buf); },
    async removeBinary(_p, paths) { paths.forEach((p) => s.bin.delete(p)); },
    async addSiteFile(row) { s.extra.push({ path: row.path, size_bytes: row.size_bytes, stored_in: row.stored_in }); },
    async putText(_p, path, text) { s.files.set(path, text); },
    async removeText(_p, paths) { paths.forEach((p) => s.files.delete(p)); },
    async removeSiteFilesByPath(_p, paths) { s.extra = s.extra.filter((x) => !paths.includes(x.path)); },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.files.has(p)).map((p) => [p, s.files.get(p)])); },
    async writeTexts(_p, map) {
      s.writes++;
      if (s.writes <= failWrite) throw new Error('boom');
      for (const [k, v] of map) s.files.set(k, v);
    },
    async setSizes(_p, list) { list.forEach(({ path, size }) => s.sizes.set(path, size)); },
    async recentChat() { return chat; },
    ...(secNotes ? { async securityNotes() { return secNotes; } } : {}),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = 'u1'; next(); });
  s.logs = [];
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => enabled, transform, log: (l) => s.logs.push(l), publishedUrl: async () => published, now: () => s.t,
    requireOwner: async (req, res, id) => { if (id !== 'p1') { res.status(404).json({}); return false; } return true; },
    callModel: async (req) => {
      s.calls.push(req);
      if (s.hold) await s.hold;
      s.t += tick;
      const content = s.replies.shift() ?? [];
      return { content, stopReason: content.stopReason, usage: s.usage ?? { input_tokens: 100, output_tokens: 10 } };
    },
    accumulate: (id, rec) => s.acc.push({ id, ...rec }),
    ...(audit ? { auditIssues: async () => audit, perfIgnore: async (_p, entries) => { s.ignored = entries; } } : {}),
  });
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const post = (path, body, headers = {}) => new Promise((resolve, reject) => {
    const rq = http.request({ port, method: 'POST', path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null }));
    });
    rq.on('error', reject); rq.end(JSON.stringify(body ?? {}));
  });
  const send = (message = 'el juul cuesta 700', h = { 'x-forge-intent-id': 'i1' }, assetIds) => post('/api/projects/p1/static-edit', { message, assetIds }, h);
  return { s, send, post, port, close: () => server.close(), setHold: (p) => { s.hold = p; } };
}

const good = turn(rep('index.html', 'Juul 600', 'Juul 700'), fin('Listo, 700.'));

test('éxito: guarda, actualiza tamaño y cobra tokens con intentType static_edit', async () => {
  const w = await start({ replies: [good] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body], [200, { summary: 'Listo, 700.', changed: ['index.html'], aiChanged: [] }]);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
    assert.equal(w.s.sizes.get('index.html'), Buffer.byteLength(w.s.files.get('index.html')));
    assert.deepEqual(w.s.acc, [{ id: 'i1', userId: 'u1', projectId: 'p1', intentType: 'static_edit', tokensInput: 100, tokensOutput: 10 }]);
    assert.ok(w.s.calls[0].system[1].cache_control);
    assert.deepEqual(w.s.calls[0].tools.map((t) => t.name), ['view_file', 'search_files', 'replace_in_file', 'replace_everywhere', 'create_file', 'delete_file', 'recipe', 'note', 'cannot', 'answer', 'finish']);
  } finally { w.close(); }
});

test('varios pasos: view_file, dos cambios, finish; cobra cada llamada y la caché no cambia', async () => {
  const w = await start({ replies: [turn(view('index.html', 1, 5)), turn(rep('index.html', 'Juul 600', 'Juul 700')), turn(rep('index.html', 'price = 600', 'price = 700'), fin('Cambié el precio.'))] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.summary, r.body.changed], [200, 'Cambié el precio.', ['index.html']]);
    assert.match(w.s.files.get('index.html'), /Juul 700.*price = 700/);
    assert.equal(w.s.acc.length, 3);
    assert.match(lastResults(w.s.calls[1]), /index\.html \(lines 1-1 of 1\)/);
    // el bloque de archivos es el MISMO en todos los turnos (los cambios viven en la copia de trabajo)
    assert.equal(w.s.calls[2].system[1].text, w.s.calls[0].system[1].text);
    assert.match(w.s.logs[0], / calls=3 tools=4 turns=3 /);
  } finally { w.close(); }
});

test('un error de herramienta se corrige en el mismo ciclo (no hay reintento único)', async () => {
  const w = await start({ replies: [turn(rep('index.html', 'Juul 6000', 'x')), turn(rep('index.html', 'Juul 600', 'Juul 700'), fin('ok'))] });
  try {
    assert.equal((await w.send()).status, 200);
    assert.match(lastResults(w.s.calls[1]), /Not found in index\.html[\s\S]*L1: /);
    assert.match(lastResults(w.s.calls[1]), /is_error/);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
  } finally { w.close(); }
});

test('finish rechazado por sintaxis, el ciclo sigue y luego se corrige', async () => {
  const w = await start({ replies: [turn(rep('index.html', 'const price = 600;', 'const price = ;'), fin('mal')), turn(rep('index.html', 'const price = ;', 'const price = 700;'), fin('bien'))] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.summary], [200, 'bien']);
    assert.match(lastResults(w.s.calls[1]), /finish rejected, nothing was saved[\s\S]*syntax error/);
    assert.match(w.s.files.get('index.html'), /price = 700/);
    assert.equal(w.s.writes, 1);
  } finally { w.close(); }
});

test('finish rechazado por truncado: falta </html> o encoge más de 40%', async () => {
  const w = await start({ replies: [turn(rep('index.html', '</body></html>', '</body>'), fin('x')), turn(rep('index.html', '</body>', '</body></html>'), fin('listo'))] });
  const w2 = await start({ files: { 'a.js': 'let a = 1; let b = 2; let c = 3;', 'index.html': HTML }, replies: [turn(rep('a.js', 'let a = 1; let b = 2; ', ''), fin('x')), turn(call('cannot', { message: 'no' }))] });
  try {
    assert.equal((await w.send()).status, 200);
    assert.match(lastResults(w.s.calls[1]), /closing <\/html> is missing/);
    await w2.send();
    assert.match(lastResults(w2.s.calls[1]), /shrank by more than 40%/);
    assert.equal(w2.s.writes, 0);
  } finally { w.close(); w2.close(); }
});

test('texto suelto se descarta: ni en la respuesta, ni en lo guardado, ni en el historial del ciclo', async () => {
  const RAW = 'FILE: index.html <<<<<<< SEARCH Juul ======= {"summary":"CRUDO"} >>>>>>> REPLACE DB_CHANGE';
  const w = await start({ replies: [turn(say(RAW), rep('index.html', 'Juul 600', 'Juul 700')), turn(say(`${RAW} otra vez`), fin('Listo.'))] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.summary], [200, 'Listo.']);
    assert.doesNotMatch(JSON.stringify(r.body), /CRUDO|SEARCH|REPLACE|DB_CHANGE/);
    assert.doesNotMatch(w.s.files.get('index.html'), /CRUDO|SEARCH|REPLACE/);
    assert.doesNotMatch(JSON.stringify(w.s.calls[1].messages), /CRUDO|SEARCH/);   // ni siquiera se le devuelve al modelo
    assert.doesNotMatch(w.s.logs.join(), /CRUDO/);
  } finally { w.close(); }
});

test('sin herramientas: un recordatorio, una sola vez; sin texto, 422 y nada guardado', async () => {
  const w = await start({ replies: [turn(), turn()] });
  const w2 = await start({ replies: [turn(say('hola')), turn(rep('index.html', 'Juul 600', 'Juul 700'), fin('ya'))] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.error], [422, MSG.failed]);
    assert.equal(w.s.calls.length, 2);
    assert.match(w.s.calls[1].messages.at(-1).content, /Use the tools/);
    assert.equal(w.s.writes, 0);
    assert.equal((await w2.send()).status, 200);
  } finally { w.close(); w2.close(); }
});

// CM3: «¿se puede que le llegue a otra persona?» contestado en texto, sin herramientas: es la respuesta, no «no pude aplicar ese cambio».
test('CM3: texto suelto sin cambios = respuesta (el primero); si ya tocó archivos sin finish, sigue el 422 y nada guardado', async () => {
  const w = await start({ replies: [turn(say('Hoy solo hay un destino.')), turn(say('otra cosa'))] });
  const w2 = await start({ replies: [turn(rep('index.html', 'Juul 600', 'Juul 700')), turn(say('Listo, cambié el precio.')), turn(say('ya'))] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body], [200, { summary: 'Hoy solo hay un destino.', changed: [], answer: true }]);
    assert.equal(w.s.writes, 0);
    const r2 = await w2.send();
    assert.deepEqual([r2.status, r2.body.error], [422, MSG.failed]);
    assert.equal(w2.s.writes, 0);
    assert.doesNotMatch(w2.s.files.get('index.html'), /Juul 700/);
  } finally { w.close(); w2.close(); }
});

test('cannot: se devuelve el mensaje y no se toca nada, aunque ya hubiera cambios en la copia', async () => {
  const w = await start({ replies: [turn(rep('index.html', 'Juul 600', 'X'), cannot('Todavía no puedo poner fotos nuevas.'))] });
  try {
    const r = await w.send('pon esta foto');
    assert.deepEqual(r.body, { summary: 'Todavía no puedo poner fotos nuevas.', changed: [] });
    assert.equal(w.s.writes, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.match(w.s.logs[0], /result=no_puedo/);
  } finally { w.close(); }
});

test('A+ replace_everywhere: literal en todos los archivos, patrón con {url_path} y $1, filtro por extensión y frenos', () => {
  const ws = createWorkspace(new Map([
    ['index.html', '<link rel="canonical" href="https://www.c.com/">\r\n<a href="https://www.c.com/x.html">'],
    ['blog/index.html', '<link rel="canonical" href="https://www.c.com/old">'],
    ['a$b.html', '<link rel="canonical" href="https://www.c.com/zz">'],
    ['sitemap.xml', '<loc>https://www.c.com/</loc>'],
  ]));
  assert.match(ws.replaceEverywhere('https://www.c.com', 'https://c.com', { ext: 'xml' }).text, /1 change in 1 file/);
  assert.equal(ws.work.get('sitemap.xml'), '<loc>https://c.com/</loc>');
  assert.match(ws.work.get('index.html'), /www/, 'ext deja fuera los .html');
  const r = ws.replaceEverywhere('<link rel="canonical" href="https://www\\.c\\.com/([^"]*)">', '<link rel="canonical" href="https://c.com/{url_path}" data-was="$1">', { regex: true, ext: 'html' });
  assert.match(r.text, /3 changes in 3 files/);
  assert.match(ws.work.get('index.html'), /^<link rel="canonical" href="https:\/\/c\.com\/" data-was="">\r\n/);
  assert.match(ws.work.get('blog/index.html'), /href="https:\/\/c\.com\/blog\/" data-was="old"/);
  assert.match(ws.work.get('a$b.html'), /href="https:\/\/c\.com\/a\$b\.html" data-was="zz"/, 'un $ en la ruta no se lee como $1');
  assert.match(ws.replaceEverywhere('\n<a', '\n<b').text, /1 change/, 'el salto de línea se adapta a CRLF');
  assert.match(ws.replaceEverywhere('no-existe', 'x').text, /No matches/);
  for (const [old, why] of [['(a+)+', /nested/], ['x*', /empty/], ['(', /invalid regex/]]) assert.match(ws.replaceEverywhere(old, 'y', { regex: true }).text, why);
  assert.equal(ws.replaceEverywhere('', 'y').ok, false);
});

test('A+ Arreglo de SEO: Wyrd escribe el sitemap con todas las páginas aunque el modelo no lo toque', async () => {
  const w = await start({ files: { 'index.html': HTML, 'sitemap.xml': '<urlset><url><loc>https://www.viejo.mx/</loc></url></urlset>' }, published: 'https://c.mx', replies: [turn(fin('Listo.'))] });
  try {
    const r = await w.send('Arreglo de SEO: arregla lo que falta para que Google encuentre y muestre bien el sitio.');
    assert.equal(r.status, 200);
    assert.ok(r.body.changed.includes('sitemap.xml'));
    assert.match(w.s.files.get('sitemap.xml'), /<loc>https:\/\/c\.mx\/<\/loc>/);
    assert.match(JSON.stringify(w.s.calls[0].system), /Wyrd already wrote it/);
  } finally { w.close(); }
});

test('finish sin ningún cambio: responde el resumen y no escribe nada', async () => {
  const w = await start({ replies: [turn(fin('Ya estaba así.'))] });
  try {
    const r = await w.send('pon el título');
    assert.deepEqual(r.body, { summary: 'Ya estaba así.', changed: [], aiChanged: [] });
    assert.equal(w.s.writes, 0);
  } finally { w.close(); }
});

test('topes: 40 llamadas a herramientas, 24 turnos y 300 s; nada guardado y mensaje fijo', async () => {
  const many = (n) => Array.from({ length: n }, () => view('index.html', 1, 1));
  const byTools = await start({ replies: [turn(...many(41))] });
  const byTools2 = await start({ replies: [turn(...many(20)), turn(...many(20)), turn(rep('index.html', 'Juul 600', 'Juul 700'), fin('ya'))] });   // la llamada 41 es el replace
  const byTurns = await start({ replies: Array.from({ length: 30 }, () => turn(view('index.html', 1, 1))) });
  const byTime = await start({ tick: 80000, replies: Array.from({ length: 6 }, () => turn(view('index.html', 1, 1))) });
  try {
    for (const w of [byTools, byTools2, byTurns, byTime]) {
      const r = await w.send();
      assert.deepEqual([r.status, r.body.error], [422, MSG.tooBig]);
      assert.equal(w.s.writes, 0);
      assert.match(w.s.logs[0], /result=limit/);
    }
    assert.equal(byTurns.s.calls.length, LOOP_LIMITS.turns);
    assert.equal(byTime.s.calls.length, 4);   // 4 × 80 s ≥ 300 s
    assert.equal(byTools2.s.files.get('index.html'), HTML);
  } finally { [byTools, byTools2, byTurns, byTime].forEach((w) => w.close()); }
});

test('P2: casi sin tiempo se pide cerrar una sola vez, y lo completo se guarda', async () => {
  const w = await start({ tick: 130000, replies: [turn(view('index.html', 1, 1)), turn(rep('index.html', 'Juul 600', 'Juul 700')), turn(fin('Cambié el precio; falta el menú.'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
    const warned = (i) => JSON.stringify(w.s.calls[i].messages.at(-1).content).includes('TIME IS ALMOST UP');
    assert.deepEqual([warned(1), warned(2)], [false, true]);   // a los 260 s (≥ 255 s), solo una vez
  } finally { w.close(); }
});

test('una respuesta cortada por tamaño no ejecuta la llamada a medias', async () => {
  const cut = Object.assign(turn(rep('index.html', 'Juul 600', 'Juul 7')), { stopReason: 'max_tokens' });
  const w = await start({ replies: [cut, turn(rep('index.html', 'Juul 600', 'Juul 700'), fin('ok'))] });
  try {
    assert.equal((await w.send()).status, 200);
    assert.match(w.s.calls[1].messages.at(-1).content, /cut off/);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
  } finally { w.close(); }
});

test('el historial va al modelo y el pedido actual no se duplica', async () => {
  const w = await start({ replies: [good], chat: [{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'listo' }, { role: 'user', content: 'el juul cuesta 700' }] });
  try {
    await w.send();
    assert.deepEqual(w.s.calls[0].messages.map((m) => m.content), ['hola', 'listo', 'el juul cuesta 700']);
  } finally { w.close(); }
});

test('fallo al guardar: vuelve a escribir lo anterior y responde 500', async () => {
  const w = await start({ replies: [good], failWrite: 1 });
  try {
    const r = await w.send();
    assert.equal(r.status, 500);
    assert.equal(w.s.writes, 2);
    assert.equal(w.s.files.get('index.html'), HTML);
  } finally { w.close(); }
});

test('A5: un archivo pesado NO bloquea a los demás: sale de los editables, se ve en el mapa y el resto se edita normal', async () => {
  const heavy = 'a'.repeat(EDIT_LIMITS.fileBytes + 1);
  const w = await start({ files: { 'index.html': HTML, 'pesado.html': heavy }, replies: [good] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.changed], [200, ['index.html']]);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
    assert.equal(w.s.files.get('pesado.html'), heavy);                                   // intacto
    const sys = JSON.stringify(w.s.calls[0].system);
    assert.ok(sys.includes('pesado.html (too heavy to edit)'));
    assert.match(sys, /HEAVY FILES/);
    assert.ok(sys.includes(MSG.tooHeavy));                                                // el «cannot» usa el mensaje de hoy
    assert.ok(!sys.includes(heavy.slice(0, 50)));                                         // su contenido no va al modelo
  } finally { w.close(); }
});

test('un archivo editable de más de 400 KB: no se llama al modelo', async () => {
  const w = await start({ files: { 'index.html': 'a'.repeat(EDIT_LIMITS.fileBytes + 1) } });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.error], [413, MSG.tooHeavy]);
    assert.equal(w.s.calls.length, 0);
  } finally { w.close(); }
});

test('apagado, generado y mensaje inválido se rechazan sin llamar al modelo', async () => {
  const off = await start({ enabled: false });
  const gen = await start({ kind: 'generated' });
  try {
    assert.equal((await off.send()).status, 404);
    assert.equal((await gen.send()).status, 409);
    assert.equal((await gen.send('')).status, 400);
    assert.equal((await gen.send('x'.repeat(2001))).status, 400);
    assert.equal(off.s.calls.length + gen.s.calls.length, 0);
  } finally { off.close(); gen.close(); }
});

test('candado: el segundo retoque simultáneo recibe 409 y el primero termina bien', async () => {
  const w = await start({ replies: [good] });
  let open; w.setHold(new Promise((r) => { open = r; }));
  try {
    const first = w.send();
    await new Promise((r) => setTimeout(r, 100));
    const second = await w.send('otro');
    assert.deepEqual([second.status, second.body.error], [409, MSG.busy]);
    open();
    assert.equal((await first).status, 200);
    w.setHold(null);
  } finally { w.close(); }
});

test('sin cabecera de intent el servidor pone su id y acumula igual', async () => {
  const w = await start({ replies: [good] });
  try {
    assert.equal((await w.send('el juul cuesta 700', {})).status, 200);
    assert.equal(w.s.acc.length, 1);
    assert.match(w.s.acc[0].id, /^[0-9a-f-]{36}$/);
  } finally { w.close(); }
});

test('los tokens de caché se suman a la entrada que se cobra', async () => {
  const w = await start({ replies: [good] });
  w.s.usage = { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 5000, cache_read_input_tokens: 300 };
  try {
    await w.send();
    assert.deepEqual([w.s.acc[0].tokensInput, w.s.acc[0].tokensOutput], [5400, 10]);
  } finally { w.close(); }
});

test('una línea de registro por retoque: éxito y fallo, con tools= y turns=', async () => {
  const w = await start({ replies: [good] });
  const f = await start({ replies: [turn(), turn()] });
  w.s.usage = { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 7, cache_read_input_tokens: 3 };
  try {
    await w.send(); await f.send();
    assert.equal(w.s.logs.length, 1);
    assert.match(w.s.logs[0], /^\[static-edit\] project=p1 ms=\d+ calls=1 tools=2 turns=1 input=100 output=10 cache_write=7 cache_read=3 result=ok ai=0 checks=0 auto_repair=0$/);
    assert.equal(f.s.logs.length, 1);
    assert.match(f.s.logs[0], /calls=2 tools=0 turns=2 input=200 output=20 cache_write=0 cache_read=0 result=rejected ai=0 checks=0 auto_repair=0$/);
    assert.doesNotMatch(w.s.logs[0], /juul/);
  } finally { w.close(); f.close(); }
});

// --- B2: fotos nuevas ---
const img = (id, name, extra = {}) => ({ id, kind: 'image', mime_type: 'image/webp', size_bytes: 1000, original_name: name, ...extra });
const useImg = (path) => turn(rep('index.html', 'Juul 600', `Juul 700<img src="${path}">`), fin('Puse la foto.'));

test('nombre limpio: minúsculas, guiones, sin acentos, sufijos si ya existe', () => {
  const taken = new Set();
  assert.equal(cleanAssetName('Turquesa Ñandú (1).JPG', 'image/webp', taken), 'assets/turquesa-nandu-1.webp');
  assert.equal(cleanAssetName('???.png', 'image/png', taken), 'assets/imagen.png');
  taken.add('assets/negro.webp'); taken.add('assets/negro-2.webp');
  assert.equal(cleanAssetName('Negro.jpg', 'image/webp', taken), 'assets/negro-3.webp');
  assert.equal(cleanAssetName('a.pdf', 'application/pdf', taken), null);
  // archivo del sitio (mime null): conserva su extensión
  assert.equal(cleanAssetName('Favicon.ICO', null, taken), 'assets/favicon.ico');
  taken.add('assets/favicon.ico');
  assert.equal(cleanAssetName('favicon.ico', null, taken), 'assets/favicon-2.ico');
  assert.equal(cleanAssetName('sin-extension', null, taken), null);
});

test('planAssets: un archivo del sitio (kind file) se copia con su extensión', () => {
  const r = planAssets(['f'], [img('f', 'site.webmanifest', { kind: 'file', mime_type: 'application/manifest+json' })], []);
  assert.deepEqual(r.items.map((i) => i.path), ['assets/site.webmanifest']);
});

test('planAssets: más de 6, documento, de otro proyecto, tamaño y total', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => img(`a${i}`, `f${i}.jpg`));
  const ids = (n) => rows(n).map((r) => r.id);
  assert.equal(planAssets(ids(7), rows(7), []).error.code, 'TOO_MANY_IMAGES');
  assert.equal(planAssets(ids(6), rows(6), []).items.length, 6);
  assert.equal(planAssets(['d'], [img('d', 'x.pdf', { kind: 'document', mime_type: 'application/pdf' })], []).error.code, 'NOT_IMAGE');
  assert.equal(planAssets(['x'], [], []).error.code, 'FOREIGN_ASSET');
  assert.equal(planAssets(['b'], [img('b', 'b.jpg', { size_bytes: 11 * 1024 * 1024 })], []).error.code, 'TOO_LARGE');
  assert.equal(planAssets(['c'], [img('c', 'c.jpg', { size_bytes: 5 * 1024 * 1024 })], [{ path: 'v.mp4', size_bytes: 77 * 1024 * 1024 }]).error.code, 'TOO_LARGE');
  const full = Array.from({ length: 3000 }, (_, i) => ({ path: `f${i}.css`, size_bytes: 1 }));
  assert.equal(planAssets(['c'], [img('c', 'c.jpg')], full).error.code, 'TOO_MANY');
});

test('éxito con fotos: archivo + fila + HTML que la referencia, el modelo la ve y el prompt ya no veta fotos', async () => {
  const w = await start({ assets: [img('a1', 'Negro.jpg'), img('a2', 'Plata.jpg')], replies: [useImg('assets/negro.webp')], published: 'https://tienda.example' });
  try {
    const r = await w.send('úsalas', undefined, ['a1', 'a2']);
    assert.equal(r.status, 200);
    assert.match(w.s.files.get('index.html'), /assets\/negro\.webp/);
    // CLIP1b (opción B): la de plata no se usó pero se queda; lo adjuntado para el sitio no se borra al guardar
    assert.deepEqual([...w.s.bin.keys()], ['assets/negro.webp', 'assets/plata.webp']);
    assert.deepEqual(w.s.extra.map((x) => [x.path, x.stored_in]), [['assets/negro.webp', 'bucket'], ['assets/plata.webp', 'bucket']]);
    const content = w.s.calls[0].messages.at(-1).content;
    assert.deepEqual(content.map((b) => b.type), ['image', 'image', 'text']);
    assert.match(content[2].text, /assets\/negro\.webp[\s\S]*assets\/plata\.webp[\s\S]*https:\/\/tienda\.example/);
    assert.doesNotMatch(w.s.calls[0].system[0].text, /did not attach/);
  } finally { w.close(); }
});

test('sin adjuntos el prompt pide adjuntar la foto', async () => {
  const w = await start({ replies: [turn(cannot('Adjunta la foto en el chat y dime dónde ponerla.'))] });
  try {
    const r = await w.send('pon una foto del producto');
    assert.match(r.body.summary, /Adjunta la foto/);
    assert.match(w.s.calls[0].system[0].text, /did not attach/);
    assert.equal(w.s.writes, 0);
  } finally { w.close(); }
});

test('si el retoque falla, no se guarda o es cannot: se borra lo copiado', async () => {
  const cases = [
    await start({ assets: [img('a1', 'a.jpg')], replies: [turn(say('a')), turn(say('b'))] },),                  // sin finish
    await start({ assets: [img('a1', 'a.jpg')], replies: [useImg('assets/a.webp')], failWrite: 1 }),           // no se guarda
    await start({ assets: [img('a1', 'a.jpg')], replies: [turn(cannot('no'))] }),
  ];
  try {
    for (const w of cases) {
      const r = await w.send('x', undefined, ['a1']);
      assert.notEqual(r.status === 200 && r.body.changed.length, 1);
      assert.equal(w.s.bin.size, 0);
      assert.deepEqual(w.s.extra, []);
    }
  } finally { cases.forEach((w) => w.close()); }
});

test('adjuntos inválidos se rechazan sin copiar ni llamar al modelo', async () => {
  const w = await start({ assets: [img('d', 'x.pdf', { kind: 'document', mime_type: 'application/pdf' }), ...Array.from({ length: 7 }, (_, i) => img(`m${i}`, `m${i}.jpg`)), img('o', 'o.jpg', { project_id: 'otro' })] });
  try {
    assert.equal((await w.send('x', undefined, ['d'])).body.code, 'NOT_IMAGE');
    assert.equal((await w.send('x', undefined, ['o'])).body.code, 'FOREIGN_ASSET');
    assert.equal((await w.send('x', undefined, Array.from({ length: 7 }, (_, i) => `m${i}`))).body.code, 'TOO_MANY_IMAGES');
    assert.equal(w.s.calls.length + w.s.bin.size, 0);
  } finally { w.close(); }
});

test('E2b: captura de referencia → el modelo la ve y NO se guarda en el sitio ni en su almacén ni en la lista de archivos', async () => {
  const w = await start({ assets: [img('r1', 'captura.png', { mime_type: 'image/png' })], replies: [good] });
  try {
    const r = await w.post('/api/projects/p1/static-edit', { message: 'que se parezca a esto', refIds: ['r1'] }, { 'x-forge-intent-id': 'i1' });
    assert.equal(r.status, 200);
    assert.equal(w.s.bin.size, 0);
    assert.deepEqual(w.s.extra, []);
    const content = w.s.calls[0].messages.at(-1).content;
    assert.deepEqual(content.map((b) => b.type), ['image', 'text']);
    assert.match(content[1].text, /Reference screenshots \(look only; they are NOT site files, never link to them\)/);
    assert.doesNotMatch(JSON.stringify(w.s.calls[0].system), /captura/);
  } finally { w.close(); }
});

test('E2b: referencias inválidas se rechazan sin llamar al modelo (4ª captura, documento, ajena, repetida como del sitio)', async () => {
  const w = await start({ assets: [...Array.from({ length: 4 }, (_, i) => img(`r${i}`, `r${i}.png`, { mime_type: 'image/png' })), img('d', 'x.pdf', { kind: 'document', mime_type: 'application/pdf' }), img('o', 'o.png', { mime_type: 'image/png', project_id: 'otro' })] });
  try {
    const go = (refIds, assetIds) => w.post('/api/projects/p1/static-edit', { message: 'x', refIds, assetIds });
    assert.equal((await go(['r0', 'r1', 'r2', 'r3'])).body.code, 'TOO_MANY_REFS');
    assert.equal((await go(['d'])).body.code, 'NOT_IMAGE');
    assert.equal((await go(['o'])).body.code, 'FOREIGN_ASSET');
    assert.equal((await go(['r0'], ['r0'])).body.code, 'BAD_REF');
    assert.equal(w.s.calls.length + w.s.bin.size, 0);
  } finally { w.close(); }
});

const note = (text) => call('note', { text });

test('E3: NOTAS.md va al modelo como preferencias y la herramienta note la crece (con fecha, máx. 3, se menciona en el resumen)', async () => {
  const w = await start({ files: { 'index.html': HTML, 'NOTAS.md': '# Reglas\nUsar rojo.\n' }, replies: [turn(note('los precios siempre con MXN'), note('- nunca signos de exclamación'), note('los precios siempre con MXN'), note('tercera'), note('cuarta'), rep('index.html', 'Juul 600', 'Juul 700'), fin('Listo.'))] });
  try {
    const r = await w.send('de ahora en adelante los precios llevan MXN');
    assert.equal(r.status, 200);
    assert.equal(r.body.summary, 'Listo. Anoté estas reglas para después.');
    assert.deepEqual(r.body.notes, ['los precios siempre con MXN', 'nunca signos de exclamación', 'tercera']);   // la repetida no cuenta; la 4ª se rechazó
    const saved = w.s.files.get('NOTAS.md');
    assert.match(saved, /^# Reglas\nUsar rojo\.\n\n## Notas de Wyrd\n- \d{4}-\d\d-\d\d: los precios siempre con MXN\n- \d{4}-\d\d-\d\d: nunca signos de exclamación\n- \d{4}-\d\d-\d\d: tercera\n$/);
    assert.equal(w.s.sizes.get('NOTAS.md'), Buffer.byteLength(saved));
    assert.deepEqual(r.body.changed, ['index.html']);   // NOTAS.md no es un archivo cambiado por el modelo
    const sys = JSON.stringify(w.s.calls[0].system);
    assert.match(sys, /follow them as preferences/); assert.match(sys, /Usar rojo/);
    assert.match(JSON.stringify(w.s.calls[0].tools.find((t) => t.name === 'note')), /standing rule/);
  } finally { w.close(); }
});

test('E3: sin NOTAS.md se crea al guardar la primera nota (también si el retoque solo anota); si se rechaza, no se guarda', async () => {
  const w = await start({ replies: [turn(note('tono formal'), fin('Anotado.'))] });
  try {
    const r = await w.send('de ahora en adelante tono formal');
    assert.equal(r.status, 200); assert.deepEqual(r.body.changed, []);
    assert.match(w.s.files.get('NOTAS.md'), /^## Notas de Wyrd\n- \d{4}-\d\d-\d\d: tono formal\n$/);
    assert.deepEqual(w.s.extra.map((x) => [x.path, x.stored_in]), [['NOTAS.md', 'files']]);
    assert.doesNotMatch(JSON.stringify(w.s.calls[0].system), /Project notes/);   // sin notas no hay bloque
  } finally { w.close(); }
  const bad = await start({ replies: [turn(note('regla'), cannot('No puedo.'))] });
  try {
    await bad.send('x');
    assert.equal(bad.s.files.has('NOTAS.md'), false);
  } finally { bad.close(); }
});

test('note_fix: corrige la frase que el retoque volvió falsa (exacta, una vez; el encabezado no); sin NOTAS.md no se ofrece', async () => {
  const fix = (o, n) => call('note_fix', { old: o, new: n });
  const NOTAS = '# Reglas\nUsar rojo.\nEl sitio no tiene pixel de Meta.\n\n## Notas de Wyrd\n- 2026-11-01: tono formal\n';
  const w = await start({ files: { 'index.html': HTML, 'NOTAS.md': NOTAS }, replies: [turn(fix('no está', 'x'), fix('## Notas de Wyrd', 'x'), fix('El sitio no tiene pixel de Meta.', 'El sitio tiene pixel de Meta (123).'), note('pixel siempre en todas las páginas'), rep('index.html', 'Juul 600', 'Juul 700'), fin('Listo.'))] });
  try {
    const r = await w.send('agrega el pixel de Meta 123');
    assert.equal(r.status, 200);
    assert.match(w.s.files.get('NOTAS.md'), /^# Reglas\nUsar rojo\.\nEl sitio tiene pixel de Meta \(123\)\.\n\n## Notas de Wyrd\n- 2026-11-01: tono formal\n- \d{4}-\d\d-\d\d: pixel siempre en todas las páginas\n$/);
    assert.equal(w.s.sizes.get('NOTAS.md'), Buffer.byteLength(w.s.files.get('NOTAS.md')));
    assert.match(r.body.summary, /Actualicé en NOTAS\.md/);
    assert.deepEqual(r.body.changed, ['index.html']);
  } finally { w.close(); }
  const none = await start({ replies: [turn(fin('Listo.'))] });
  try {
    await none.send('x');
    assert.equal(none.s.calls[0].tools.some((t) => t.name === 'note_fix'), false);
  } finally { none.close(); }
  const rejected = await start({ files: { 'index.html': HTML, 'NOTAS.md': NOTAS }, replies: [turn(fix('El sitio no tiene pixel de Meta.', 'tiene'), cannot('No puedo.'))] });
  try {
    await rejected.send('x');
    assert.equal(rejected.s.files.get('NOTAS.md'), NOTAS);   // sin finish aceptado no se guarda
  } finally { rejected.close(); }
});

test('resync recalcula size_bytes desde forge_files', async () => {
  const w = await start();
  try {
    const r = await w.post('/api/projects/p1/static-edit/resync');
    assert.deepEqual(r.body, { ok: true, updated: 1, removed: 0, added: 0 });
    assert.equal(w.s.sizes.get('index.html'), Buffer.byteLength(HTML));
  } finally { w.close(); }
});

test('B9a-2: tras restaurar, resync quita del índice los archivos de texto que ya no tienen texto (los del almacén no)', async () => {
  const w = await start({ site: [{ path: 'robots.txt', size_bytes: 40, stored_in: 'files' }, { path: 'foto.png', size_bytes: 9, stored_in: 'bucket' }] });
  try {
    const r = await w.post('/api/projects/p1/static-edit/resync');
    assert.equal(r.body.removed, 1);
    assert.deepEqual(w.s.extra.map((x) => x.path), ['foto.png']);
    assert.ok(w.s.files.has('index.html'));
  } finally { w.close(); }
});

test('C2: tras restaurar, resync devuelve al índice los archivos editables que volvieron (nunca wyrd/ ni lo que no es del sitio)', async () => {
  const w = await start({ files: { 'index.html': HTML, 'borrado.html': '<p>x</p>', 'wyrd/db.js': 'x', 'supabase/functions/pago/index.ts': 'x' } });
  w.s.unindexed = new Set(['borrado.html', 'wyrd/db.js', 'supabase/functions/pago/index.ts']);
  try {
    const r = await w.post('/api/projects/p1/static-edit/resync');
    assert.equal(r.body.added, 1);
    assert.deepEqual(w.s.extra.map((x) => [x.path, x.size_bytes, x.stored_in]), [['borrado.html', 8, 'files']]);
  } finally { w.close(); }
});

test('E3: Ajustes lee y guarda NOTAS.md (tope 40 KB; vacío sin archivo no crea nada; no mientras hay un retoque)', async () => {
  const w = await start({ files: { 'index.html': HTML, 'NOTAS.md': '# Reglas\n' } });
  const url = `http://127.0.0.1:${w.port}/api/projects/p1/static-notes`;
  const put = (text) => fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  try {
    assert.deepEqual(await (await fetch(url)).json(), { text: '# Reglas\n', max: 40960 });
    assert.equal((await put('# Nuevo\nñ')).status, 200);
    assert.equal(w.s.files.get('NOTAS.md'), '# Nuevo\nñ');
    assert.equal(w.s.sizes.get('NOTAS.md'), Buffer.byteLength('# Nuevo\nñ'));
    assert.equal((await put('x'.repeat(40961))).status, 413);
    assert.equal((await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 400);
  } finally { w.close(); }
  const e = await start();
  const eurl = `http://127.0.0.1:${e.port}/api/projects/p1/static-notes`;
  try {
    assert.equal((await (await fetch(eurl)).json()).text, '');
    assert.equal((await fetch(eurl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '  ' }) })).status, 200);
    assert.equal(e.s.files.has('NOTAS.md'), false);
    assert.equal((await fetch(eurl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hola' }) })).status, 200);
    assert.deepEqual(e.s.extra.map((x) => x.path), ['NOTAS.md']);
  } finally { e.close(); }
});

test('B8a: las notas de Seguridad («a propósito») llegan al modelo; sin notas no hay bloque', async () => {
  const w = await start({ replies: [good], secNotes: [{ kind: 'public_pii_read', table: 'prueba_equipo', reason: 'La página Equipo muestra el correo de cada uno.' }] });
  try {
    await w.send();
    const sys = JSON.stringify(w.s.calls[0].system);
    assert.match(sys, /SECURITY NOTES/);
    assert.ok(sys.includes('table prueba_equipo (public_pii_read): La página Equipo muestra el correo'));
  } finally { w.close(); }
  const w2 = await start({ replies: [good] });
  try {
    await w2.send();
    assert.doesNotMatch(JSON.stringify(w2.s.calls[0].system), /SECURITY NOTES/);
  } finally { w2.close(); }
});

test('WN5: recipe devuelve el texto, la lista va en el sistema y el registro trae recipe=; sin receta, nada', async () => {
  const w = await start({ replies: [turn(call('recipe', { name: 'store-cart-orders' })), good] });
  const f = await start({ replies: [turn(call('recipe', { name: 'nope' })), good] });
  try {
    await w.send(); await f.send();
    assert.match(JSON.stringify(w.s.calls[0].system), /RECIPES\..*store-cart-orders/);
    assert.match(lastResults(w.s.calls[1]), /RECIPE store-cart-orders/);
    assert.match(w.s.logs[0], / auto_repair=0 recipe=store-cart-orders$/);
    assert.match(lastResults(f.s.calls[1]), /Unknown recipe/);
    assert.doesNotMatch(f.s.logs[0], /recipe=/);
  } finally { w.close(); f.close(); }
});

const zf = (id, name, extra = {}) => ({ id, kind: 'file', mime_type: 'application/octet-stream', size_bytes: 10, original_name: name, ...extra });

test('CLIP2 planPlaced: ruta del zip, reemplazo marcado, y rutas/tipos prohibidos', () => {
  const r = planPlaced([{ id: 'a', path: 'assets/img/i.png' }, { id: 'b', path: 'favicon.ico' }], [zf('a', 'x'), zf('b', 'y')], [{ path: 'favicon.ico', size_bytes: 5, stored_in: 'bucket' }]);
  assert.deepEqual(r.items.map((i) => [i.path, Boolean(i.old)]), [['assets/img/i.png', false], ['favicon.ico', true]]);
  for (const path of ['../x.png', 'index.html', 'wyrd/db.js', 'NOTAS.md', 'a.exe', 'package.json']) {
    assert.equal(planPlaced([{ id: 'a', path }], [zf('a', 'x')], []).error.code, 'BAD_PATH', path);
  }
  assert.equal(planPlaced([{ id: 'a', path: 'a.png' }], [img('a', 'a.jpg')], []).error.code, 'BAD_PATH');      // solo kind file
  assert.equal(planPlaced([{ id: 'z', path: 'a.png' }], [], []).error.code, 'FOREIGN_ASSET');
  assert.equal(planPlaced([{ id: 'a', path: 'a.png' }, { id: 'a', path: 'a.png' }], [zf('a', 'x')], []).error.code, 'DUPLICATE');
});

test('CLIP2: los archivos del zip entran con su ruta, reemplazan, y se quedan aunque el retoque no se haga', async () => {
  const w = await start({
    assets: [zf('z1', 'assets/a.webp'), zf('z2', 'site.webmanifest')],
    site: [{ path: 'assets/a.webp', size_bytes: 999, stored_in: 'bucket' }],
    replies: [turn(cannot('no'))],
  });
  w.s.bin.set('assets/a.webp', Buffer.from('viejo'));
  try {
    const r = await w.post('/api/projects/p1/static-edit', { message: 'guarda el zip', placed: [{ id: 'z1', path: 'assets/a.webp' }, { id: 'z2', path: 'site.webmanifest' }] }, { 'x-forge-intent-id': 'i1' });
    assert.equal(r.status, 200);
    assert.equal(w.s.bin.get('assets/a.webp').toString(), 'bytes-de-z1');                    // reemplazado
    assert.deepEqual(w.s.extra.filter((x) => x.path === 'assets/a.webp').map((x) => x.size_bytes), [11]);   // una sola fila, con el tamaño nuevo
    assert.equal(w.s.files.get('site.webmanifest'), 'bytes-de-z2');                          // texto → editable por chat
    assert.match(w.s.calls[0].messages.at(-1).content.at(-1).text, /Files added from a zip[^\n]*assets\/a\.webp, site\.webmanifest/);
  } finally { w.close(); }
});

// --- CLIP3: documentos para LEER (PDF, Word, Excel, CSV) ---
const doc = (id, name, mime, extra = {}) => ({ id, kind: 'document', mime_type: mime, size_bytes: 1000, original_name: name, ...extra });
const PDF = 'application/pdf';

test('CLIP3: PDF y CSV se leen (bloques de documento, el último con caché) y, sin pedirlo, el PDF NO queda en el sitio', async () => {
  const w = await start({ assets: [doc('p1', 'Menú.pdf', PDF), doc('c1', 'precios.csv', 'text/csv')], replies: [good] });
  try {
    const r = await w.post('/api/projects/p1/static-edit', { message: 'pon los precios del menú', docIds: ['p1', 'c1'] }, { 'x-forge-intent-id': 'i1' });
    assert.equal(r.status, 200);
    const content = w.s.calls[0].messages.at(-1).content;
    assert.deepEqual(content.map((b) => b.type), ['document', 'document', 'text']);
    assert.deepEqual([content[0].source.type, content[0].source.media_type, Buffer.from(content[0].source.data, 'base64').toString(), content[0].title], ['base64', PDF, 'bytes-de-p1', 'Menú.pdf']);
    assert.deepEqual([content[1].source.type, content[1].source.data, content[1].cache_control?.type], ['text', 'bytes-de-c1', 'ephemeral']);
    assert.equal(content[0].cache_control, undefined);
    assert.match(content[2].text, /Documents attached for you to READ[\s\S]*1\. Menú\.pdf\n2\. precios\.csv\n[\s\S]*copy of Menú\.pdf is ready at assets\/menu\.pdf[\s\S]*ONLY if the user explicitly asks/);
    assert.equal(w.s.bin.size, 0, 'la copia sin usar se borra');
    assert.deepEqual(w.s.extra, []);
  } finally { w.close(); }
});

test('CLIP3: si el pedido es ofrecer el PDF y el sitio lo enlaza, la copia se queda en assets/', async () => {
  const link = turn(rep('index.html', 'Juul 600', 'Juul 600 <a href="assets/menu.pdf" download>Menú completo</a>'), fin('Puse el menú para descargar.'));
  const w = await start({ assets: [doc('p1', 'Menú.pdf', PDF)], replies: [link] });
  try {
    const r = await w.post('/api/projects/p1/static-edit', { message: 'pon este PDF para descargar', docIds: ['p1'] }, { 'x-forge-intent-id': 'i1' });
    assert.equal(r.status, 200);
    assert.deepEqual([...w.s.bin.keys()], ['assets/menu.pdf']);
    assert.deepEqual(w.s.extra.map((x) => [x.path, x.stored_in]), [['assets/menu.pdf', 'bucket']]);
  } finally { w.close(); }
});

test('CLIP3: si el retoque no se guarda, la copia del PDF se borra', async () => {
  const w = await start({ assets: [doc('p1', 'Menú.pdf', PDF)], replies: [turn(cannot('no'))] });
  try {
    await w.post('/api/projects/p1/static-edit', { message: 'x', docIds: ['p1'] });
    assert.deepEqual([w.s.bin.size, w.s.extra.length], [0, 0]);
  } finally { w.close(); }
});

test('CLIP3: documentos inválidos se rechazan sin llamar al modelo (4, foto como documento, ajeno, repetido como foto, Word dañado)', async () => {
  const many = Array.from({ length: 4 }, (_, i) => doc(`d${i}`, `d${i}.pdf`, PDF));
  const w = await start({ assets: [...many, img('i1', 'a.jpg'), doc('o', 'o.pdf', PDF, { project_id: 'otro' }), doc('w', 'roto.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')] });
  try {
    const go = (docIds, assetIds) => w.post('/api/projects/p1/static-edit', { message: 'x', docIds, assetIds });
    assert.equal((await go(many.map((d) => d.id))).body.code, 'TOO_MANY_DOCS');
    assert.equal((await go(['i1'])).body.code, 'NOT_DOCUMENT');
    assert.equal((await go(['o'])).body.code, 'FOREIGN_ASSET');
    assert.equal((await go(['i1'], ['i1'])).body.code, 'BAD_DOC');
    const broken = await go(['w']);
    assert.deepEqual([broken.status, broken.body.code], [400, 'DOC_UNREADABLE']);
    assert.match(broken.body.error ?? broken.body.message ?? '', /roto\.docx/);
    assert.equal(w.s.calls.length, 0);
  } finally { w.close(); }
});

test('CLIP3: planDocs topa el peso total; un PDF con contraseña se reconoce', () => {
  assert.equal(planDocs(['a', 'b'], [doc('a', 'a.pdf', PDF, { size_bytes: 8 * 1024 * 1024 }), doc('b', 'b.pdf', PDF, { size_bytes: 8 * 1024 * 1024 })]).error.code, 'TOO_LARGE');
  assert.equal(planDocs([], []).items.length, 0);
  assert.equal(isLockedPdf(Buffer.from('%PDF-1.7 ... /Encrypt 12 0 R')), true);
  assert.equal(isLockedPdf(Buffer.from('%PDF-1.7 normal')), false);
});

test('UX1: lo que la IA escribe al usuario va con comillas rectas', () => {
  assert.equal(straightQuotes('Cambié «productos» por «tienda»'), 'Cambié "productos" por "tienda"');
  assert.deepEqual(cleanChanges([{ where: 'Menú «Inicio»', what: 'texto «x»' }]), [{ where: 'Menú "Inicio"', what: 'texto "x"' }]);
});

// UX3: una pregunta se contesta con answer (nada se guarda); en modo Chat el modelo solo ve herramientas que leen.
test('answer: contesta sin guardar nada; modo Chat = solo leer y contestar', async () => {
  const w = await start({ replies: [turn(call('answer', { text: 'Tu sitio tiene «una» página.' }))] });
  try {
    const r = await w.post('/api/projects/p1/static-edit', { message: '¿cuántas páginas tiene?', mode: 'chat' }, { 'x-forge-intent-id': 'i1' });
    assert.deepEqual([r.status, r.body], [200, { summary: 'Tu sitio tiene "una" página.', changed: [], answer: true }]);
    assert.deepEqual(w.s.calls[0].tools.map((t) => t.name), ['view_file', 'search_files', 'answer']);
    assert.ok(w.s.calls[0].system.some((b) => b.text.startsWith('CHAT MODE')));
    assert.doesNotMatch(w.s.files.get('index.html'), /Juul 700/);
  } finally { w.close(); }
});

test('modo Chat atorado: el recordatorio pide answer (no finish/cannot), el texto suelto se muestra aunque fallara answer, y sin nada el mensaje nunca dice «romper el sitio»', async () => {
  const chat = { mode: 'chat' };
  const a = await start({ replies: [turn(call('answer', { text: '' })), turn(say('Sí: agrega otro correo en Ajustes → Correo.')), turn(say('otra'))] });
  const b = await start({ replies: [turn(), turn()] });
  try {
    const ra = await a.post('/api/projects/p1/static-edit', { message: '¿le puede llegar a otra persona?', ...chat }, { 'x-forge-intent-id': 'i1' });
    assert.deepEqual([ra.status, ra.body.summary, ra.body.answer], [200, 'Sí: agrega otro correo en Ajustes → Correo.', true]);
    assert.match(JSON.stringify(a.s.calls[2].messages.at(-1).content), /Call answer \{ text \}/);
    assert.doesNotMatch(JSON.stringify(a.s.calls[2].messages.at(-1).content), /finish|cannot/);
    const rb = await b.post('/api/projects/p1/static-edit', { message: '¿qué?', ...chat }, { 'x-forge-intent-id': 'i2' });
    assert.deepEqual([rb.status, rb.body.error], [422, MSG.chatFailed]);
    assert.ok(a.s.calls[0].system.some((x) => /home page \(index\.html\) can never be deleted/.test(x.text)));
  } finally { a.close(); b.close(); }
});

test('SEO2 revisión a fondo: aunque el estudio esté en Automático solo lee, recibe lo medido y su informe puede ser largo', async () => {
  const long = `Veredicto. ${'x'.repeat(6000)}`;
  const w = await start({ replies: [turn(call('answer', { text: long }))] });
  try {
    const r = await w.post('/api/projects/p1/static-edit', { message: 'Revisión de SEO: revisa a fondo el SEO del sitio y dime qué harías.' }, { 'x-forge-intent-id': 'i1' });
    assert.equal(r.status, 200);
    assert.equal(r.body.answer, true);
    assert.equal(r.body.summary.length, long.length);   // no se corta en 4000
    assert.deepEqual(w.s.calls[0].tools.map((t) => t.name), ['view_file', 'search_files', 'answer']);
    const sys = w.s.calls[0].system.map((b) => b.text);
    assert.ok(sys.some((t) => t.startsWith('CHAT MODE')));
    assert.ok(sys.some((t) => t.startsWith('SEO REVIEW') && /Free SEO check: /.test(t)));
  } finally { w.close(); }
});

test('PI1: «Arreglo de lo auditado» manda solo lo no ignorado; audit_skip guarda el punto al aceptar finish; id ajeno → error', async () => {
  const css = { id: 'render-blocking-insight', cat: 'performance', title: 'Solicitudes que bloquean el renderizado', display: null, items: [{ url: 'https://juul.mx/styles.css' }] };
  const tti = { id: 'interactive', cat: 'performance', title: 'Tiempo necesario para interactuar', display: '5,0 s', items: [] };
  const old = { id: 'legacy-javascript-insight', cat: 'performance', title: 'JavaScript antiguo', display: null, items: [{ url: 'https://connect.facebook.net/fbevents.js' }] };
  const audit = { url: 'https://juul.mx', issues: [css, tti, old], ignored: [{ id: old.id, title: old.title, items: ['https://connect.facebook.net/fbevents.js'], reason: 'Es de Facebook.', by: 'ai', at: 'x' }] };
  const w = await start({ audit, replies: [turn(call('audit_skip', { id: old.id, reason: 'ya' })), turn(call('audit_skip', { id: css.id, reason: 'Sin él la primera pantalla parpadea.' }), fin('Lo dejé igual.'))] });
  try {
    const r = await w.send('Arreglo de lo auditado: lo que Google marcó');
    assert.equal(r.status, 200);
    const sys = JSON.stringify(w.s.calls[0].system);
    assert.match(sys, /render-blocking-insight/);
    assert.doesNotMatch(sys, /legacy-javascript-insight/);   // ya ignorado: no va a la IA
    assert.ok(w.s.calls[0].tools.some((t) => t.name === 'audit_skip'));
    assert.match(lastResults(w.s.calls[1]), /not in the list/);
    assert.deepEqual(w.s.ignored.map((e) => [e.id, e.items, e.reason, e.by]), [[css.id, ['https://juul.mx/styles.css'], 'Sin él la primera pantalla parpadea.', 'ai']]);
  } finally { w.close(); }
  const plain = await start({ audit, replies: [good] });
  try {
    await plain.send();
    assert.ok(!plain.s.calls[0].tools.some((t) => t.name === 'audit_skip'));   // un retoque normal no la ve
  } finally { plain.close(); }
});
