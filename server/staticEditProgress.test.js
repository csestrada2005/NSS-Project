// B5.1: el paso real que el usuario ve mientras el editor trabaja (`doing` de cada herramienta + GET de progreso por runId).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import { registerStaticEdit, buildTools, DOING_TOOLS } from './staticEdit.js';
import { rep, view, fin, call, turn } from './staticEditKit.js';

const HTML = '<html><body><p>Juul 600</p></body></html>';
const RUN = 'run-12345678';
const doing = (c, text) => ({ ...c, input: { ...c.input, doing: text } });

async function start({ replies = [], ttl = 20 } = {}) {
  const s = { files: new Map([['index.html', HTML]]), calls: [], replies: [...replies], gate: null, onCall: null };
  const repo = {
    async getProject(id) { return id === 'p1' ? { id, user_id: 'u1', kind: 'static' } : null; },
    async listSiteFiles() { return [...s.files.keys()].map((path) => ({ path, size_bytes: 1, stored_in: 'files' })); },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.files.has(p)).map((p) => [p, s.files.get(p)])); },
    async writeTexts(_p, map) { for (const [k, v] of map) s.files.set(k, v); },
    async setSizes() {}, async recentChat() { return []; },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => true, transform, log: () => {}, requireOwner: async () => true, progressTtlMs: ttl,
    callModel: async (req) => { s.calls.push(req); if (s.onCall) await s.onCall(s.calls.length); return { content: s.replies.shift() ?? [], usage: { input_tokens: 1, output_tokens: 1 } }; },
    accumulate: () => {},
  });
  const server = http.createServer(app).listen(0);
  const req = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method, path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null }));
    });
    rq.on('error', reject); rq.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return {
    s, close: () => server.close(),
    send: (runId = RUN, message = 'cambia el precio', headers) => req('POST', '/api/projects/p1/static-edit', { message, ...(runId ? { runId } : {}) }, headers),
    progress: (runId = RUN, headers) => req('GET', `/api/projects/p1/static-edit/progress/${runId}`, undefined, headers),
  };
}

test('las herramientas que leen o cambian algo exigen `doing`; cannot, finish y las pruebas no', () => {
  const tools = buildTools({ dbOn: true, rowsOn: true, aiOn: true, checksOn: true, testOn: true });
  for (const t of tools) {
    const has = t.input_schema.required.includes('doing') && 'doing' in t.input_schema.properties;
    assert.equal(has, DOING_TOOLS.has(t.name), t.name);
  }
  assert.deepEqual(tools.filter((t) => !DOING_TOOLS.has(t.name)).map((t) => t.name), ['set_checks', 'start_test', 'cannot', 'finish']);
});

test('los pasos salen en orden, sin repetir el mismo seguido, saneados y sin valores raros; se ven MIENTRAS el modelo trabaja', async () => {
  const w = await start({ replies: [
    turn(doing(view('index.html', 1, 1), 'Revisando dónde está el precio'), doing(view('index.html', 1, 1), 'Revisando dónde está el precio')),
    turn(doing(rep('index.html', 'Juul 600', 'Juul 700'), `  Cambiando\n el   precio\r\n${'x'.repeat(300)}`), view('index.html', 1, 1), doing(view('index.html', 1, 1), 42), doing(view('index.html', 1, 1), 'Revisando dónde está el precio')),
    turn(fin('Listo.')),
  ] });
  let mid;
  w.s.onCall = async (n) => { if (n === 2) mid = (await w.progress()).body; };
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.deepEqual(mid.done, false);
    const steps = (await w.progress()).body;
    assert.equal(steps.done, true);
    assert.equal(steps.steps.length, 3);
    assert.equal(steps.steps[0], 'Revisando dónde está el precio');
    assert.match(steps.steps[1], /^Cambiando el precio x+$/);
    assert.ok(steps.steps[1].length <= 160 && !/[\r\n]/.test(steps.steps[1]));
    assert.equal(steps.steps[2], 'Revisando dónde está el precio');         // repetir DESPUÉS de otro paso sí cuenta
    assert.deepEqual(mid.steps, ['Revisando dónde está el precio']);
    assert.equal(steps.steps.includes('42'), false);
  } finally { w.close(); }
});

test('el progreso es solo del dueño del retoque, y se borra poco después de terminar', async () => {
  const w = await start({ replies: [turn(doing(view('index.html', 1, 1), 'Revisando'), fin('ok'))], ttl: 30 });
  try {
    await w.send();
    assert.deepEqual((await w.progress()).body.steps, ['Revisando']);
    const other = await w.progress(RUN, { 'x-user': 'u2' });
    assert.equal(other.status, 404);
    assert.equal(JSON.stringify(other.body).includes('Revisando'), false);
    await new Promise((r) => setTimeout(r, 120));
    assert.deepEqual((await w.progress()).body, { steps: [], done: false });
  } finally { w.close(); }
});

test('un runId inválido se ignora; uno ajeno no se pisa y el retoque funciona igual', async () => {
  const w = await start({ replies: [turn(doing(view('index.html', 1, 1), 'Uno'), fin('a')), turn(doing(view('index.html', 1, 1), 'Dos'), fin('b')), turn(fin('c')), turn(fin('d'))], ttl: 60000 });
  try {
    assert.equal((await w.send('corto')).status, 200);                       // menos de 8 caracteres
    assert.deepEqual((await w.progress('corto')).body, { steps: [], done: false });
    assert.equal((await w.send(RUN)).status, 200);
    assert.deepEqual((await w.progress()).body.steps, ['Dos']);
    assert.equal((await w.send(RUN)).status, 200);                           // mismo runId otra vez: no se pisa
    assert.deepEqual((await w.progress()).body.steps, ['Dos']);
    assert.equal((await w.send(null)).status, 200);                          // sin runId, todo igual que antes
  } finally { w.close(); }
});
