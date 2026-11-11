import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import {
  registerStaticEdit, pickEditable, parseEditResponse, applyEditResponse, inlineScripts, MSG, EDIT_LIMITS,
} from './staticEdit.js';

const HTML = '<html><body><p>Juul 600</p><script>const price = 600;</script></body></html>';
const edit = (path, s, r) => `FILE: ${path}\n<<<<<<< SEARCH\n${s}\n=======\n${r}\n>>>>>>> REPLACE\n`;

test('editables: vendor, lib, .min, .txt/.md y los del almacén quedan fuera', () => {
  const rows = [
    { path: 'index.html', stored_in: 'files' }, { path: 'css/a.css', stored_in: 'files' }, { path: 'vendor/three.js', stored_in: 'files' },
    { path: 'js/lib/x.js', stored_in: 'files' }, { path: 'a.min.js', stored_in: 'files' }, { path: 'notes.md', stored_in: 'files' },
    { path: 'r.txt', stored_in: 'files' }, { path: 'big.js', stored_in: 'bucket' }, { path: 'logo.svg', stored_in: 'files' },
  ];
  assert.deepEqual(pickEditable(rows), ['index.html', 'css/a.css', 'logo.svg']);
});

test('parseo por archivo y resumen', () => {
  const t = edit('a.css', 'x{}', 'y{}') + edit('index.html', 'a', 'b') + 'SUMMARY: Cambié los precios.';
  const p = parseEditResponse(t);
  assert.deepEqual([...p.files.keys()], ['a.css', 'index.html']);
  assert.equal(p.summary, 'Cambié los precios.');
});

test('inlineScripts salta importmap, json, ld+json y src', () => {
  const html = '<script type="importmap">{}</script><script type="application/ld+json">{}</script><script src="a.js"></script><script type="module">import "x"</script><script>1</script>';
  assert.deepEqual(inlineScripts(html).map((s) => s.module), [true, false]);
});

test('aplica un cambio válido', async () => {
  const r = await applyEditResponse(new Map([['index.html', HTML]]), edit('index.html', 'Juul 600', 'Juul 700') + edit('index.html', 'price = 600', 'price = 700'), transform);
  assert.ok(r.ok);
  assert.match(r.changed.get('index.html'), /Juul 700.*price = 700/);
});

test('SEARCH ausente o repetido, archivo nuevo, script roto y truncado se rechazan', async () => {
  const o = new Map([['index.html', HTML + '<!-- 600 --><!-- 600 -->'], ['a.js', 'let a = 1;']]);
  const bad = async (t) => (await applyEditResponse(o, t, transform));
  assert.match((await bad(edit('index.html', 'nada', 'x'))).errors[0], /not found/);
  assert.match((await bad(edit('index.html', '<!-- 600 -->', 'x'))).errors[0], /matched 2 times/);
  assert.match((await bad(edit('nuevo.html', 'a', 'b'))).errors[0], /not an editable file/);
  assert.match((await bad(edit('index.html', 'const price = 600;', 'const price = ;'))).errors[0], /syntax error/);
  assert.match((await bad(edit('a.js', 'let a = 1;', 'let a = ('))).errors[0], /syntax error/);
  assert.match((await bad(edit('index.html', '</body></html>', '</body>'))).errors[0], /<\/html>/);
  assert.match((await bad(edit('a.js', 'let a = 1;', 'x'))).errors[0], /shrank/);
  assert.equal((await bad('no hay bloques')).ok, false);
});

// --- Endpoint con repo y modelo falsos ---
async function start({ enabled = true, kind = 'static', owner = 'u1', files = { 'index.html': HTML }, replies = [], failWrite = 0, chat = [] } = {}) {
  const s = { files: new Map(Object.entries(files)), sizes: new Map(), writes: 0, calls: [], acc: [], replies: [...replies] };
  const repo = {
    async getProject(id) { return id === 'p1' ? { id, user_id: owner, kind } : null; },
    async listSiteFiles() { return [...s.files.keys()].map((path) => ({ path, size_bytes: s.sizes.get(path) ?? 1, stored_in: 'files' })); },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.files.has(p)).map((p) => [p, s.files.get(p)])); },
    async writeTexts(_p, map) {
      s.writes++;
      if (s.writes <= failWrite) throw new Error('boom');
      for (const [k, v] of map) s.files.set(k, v);
    },
    async setSizes(_p, list) { list.forEach(({ path, size }) => s.sizes.set(path, size)); },
    async recentChat() { return chat; },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = 'u1'; next(); });
  s.logs = [];
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => enabled, transform, log: (l) => s.logs.push(l),
    requireOwner: async (req, res, id) => { if (id !== 'p1') { res.status(404).json({}); return false; } return true; },
    callModel: async (req) => {
      s.calls.push(req);
      if (s.hold) await s.hold;
      const text = s.replies.shift() ?? '';
      return { text, usage: s.usage ?? { input_tokens: 100, output_tokens: 10 } };
    },
    accumulate: (id, rec) => s.acc.push({ id, ...rec }),
  });
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const post = (path, body, headers = {}) => new Promise((resolve, reject) => {
    const rq = http.request({ port, method: 'POST', path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null }));
    });
    rq.on('error', reject); rq.end(JSON.stringify(body ?? {}));
  });
  const send = (message = 'el juul cuesta 700', h = { 'x-forge-intent-id': 'i1' }) => post('/api/projects/p1/static-edit', { message }, h);
  return { s, send, post, close: () => server.close(), setHold: (p) => { s.hold = p; }, release: () => release?.() };
}

const good = edit('index.html', 'Juul 600', 'Juul 700') + 'SUMMARY: Listo, 700.';

test('éxito: guarda, actualiza tamaño y cobra tokens con intentType static_edit', async () => {
  const w = await start({ replies: [good] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body], [200, { summary: 'Listo, 700.', changed: ['index.html'] }]);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
    assert.equal(w.s.sizes.get('index.html'), Buffer.byteLength(w.s.files.get('index.html')));
    assert.deepEqual(w.s.acc, [{ id: 'i1', userId: 'u1', projectId: 'p1', intentType: 'static_edit', tokensInput: 100, tokensOutput: 10 }]);
    assert.ok(w.s.calls[0].system[1].cache_control);
  } finally { w.close(); }
});

test('el historial va al modelo y el pedido actual no se duplica', async () => {
  const w = await start({ replies: [good], chat: [{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'listo' }, { role: 'user', content: 'el juul cuesta 700' }] });
  try {
    await w.send();
    assert.deepEqual(w.s.calls[0].messages.map((m) => m.content), ['hola', 'listo', 'el juul cuesta 700']);
  } finally { w.close(); }
});

test('un reintento que salva: cobra las dos llamadas', async () => {
  const w = await start({ replies: [edit('index.html', 'no existe', 'x'), good] });
  try {
    assert.equal((await w.send()).status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(w.s.calls[1].messages.at(-1).content, /rejected/);
    assert.equal(w.s.acc.length, 2);
  } finally { w.close(); }
});

test('doble fallo: 422, nada guardado, tokens cobrados', async () => {
  const bad = edit('index.html', 'no existe', 'x');
  const w = await start({ replies: [bad, bad] });
  try {
    const r = await w.send();
    assert.deepEqual([r.status, r.body.error], [422, MSG.failed]);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.equal(w.s.writes, 0);
    assert.equal(w.s.acc.length, 2);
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

test('NO_PUEDO: se devuelve como mensaje y no se toca nada', async () => {
  const w = await start({ replies: ['NO_PUEDO: Todavía no puedo poner fotos nuevas.'] });
  try {
    const r = await w.send('pon esta foto');
    assert.deepEqual(r.body, { summary: 'Todavía no puedo poner fotos nuevas.', changed: [] });
    assert.equal(w.s.writes, 0);
  } finally { w.close(); }
});

test('más de 300 KB editables: no se llama al modelo', async () => {
  const w = await start({ files: { 'index.html': 'a'.repeat(EDIT_LIMITS.editableBytes + 1) } });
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

test('una línea de registro por retoque: éxito y fallo', async () => {
  const w = await start({ replies: [good] });
  const bad = edit('index.html', 'no existe', 'x');
  const f = await start({ replies: [bad, bad] });
  w.s.usage = { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 7, cache_read_input_tokens: 3 };
  try {
    await w.send(); await f.send();
    assert.equal(w.s.logs.length, 1);
    assert.match(w.s.logs[0], /^\[static-edit\] project=p1 ms=\d+ calls=1 input=100 output=10 cache_write=7 cache_read=3 result=ok$/);
    assert.equal(f.s.logs.length, 1);
    assert.match(f.s.logs[0], /calls=2 input=200 output=20 cache_write=0 cache_read=0 result=rejected$/);
    assert.doesNotMatch(w.s.logs[0], /juul/);
  } finally { w.close(); f.close(); }
});

test('resync recalcula size_bytes desde forge_files', async () => {
  const w = await start();
  try {
    const r = await w.post('/api/projects/p1/static-edit/resync');
    assert.deepEqual(r.body, { ok: true, updated: 1 });
    assert.equal(w.s.sizes.get('index.html'), Buffer.byteLength(HTML));
  } finally { w.close(); }
});
