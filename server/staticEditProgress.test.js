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
    send: (runId = RUN, message = 'cambia el precio', headers, extra = {}) => req('POST', '/api/projects/p1/static-edit', { message, ...(runId ? { runId } : {}), ...extra }, headers),
    progress: (runId = RUN, headers) => req('GET', `/api/projects/p1/static-edit/progress/${runId}`, undefined, headers),
  };
}

test('las herramientas que leen o cambian algo exigen `doing`; cannot, finish y las pruebas no', () => {
  const tools = buildTools({ dbOn: true, rowsOn: true, aiOn: true, checksOn: true, testOn: true });
  for (const t of tools) {
    const has = t.input_schema.required.includes('doing') && 'doing' in t.input_schema.properties;
    assert.equal(has, DOING_TOOLS.has(t.name), t.name);
  }
  assert.deepEqual(tools.filter((t) => !DOING_TOOLS.has(t.name)).map((t) => t.name), ['set_checks', 'start_test', 'recipe', 'note', 'cannot', 'finish']);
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
    // Pasos reales del servidor al principio y al final; en medio, lo que dijo el modelo.
    assert.equal(steps.steps.length, 6);
    assert.equal(steps.steps[0], 'Leyendo tu sitio');
    assert.equal(steps.steps[1], 'Revisando dónde está el precio');
    assert.match(steps.steps[2], /^Cambiando el precio x+$/);
    assert.ok(steps.steps[2].length <= 160 && !/[\r\n]/.test(steps.steps[2]));
    assert.equal(steps.steps[3], 'Revisando dónde está el precio');         // repetir DESPUÉS de otro paso sí cuenta
    assert.deepEqual(steps.steps.slice(4), ['Comprobando los archivos', 'Guardando los cambios']);
    assert.deepEqual(mid.steps, ['Leyendo tu sitio', 'Revisando dónde está el precio']);
    assert.equal(steps.steps.includes('42'), false);
  } finally { w.close(); }
});

test('el progreso es solo del dueño del retoque, y se borra poco después de terminar', async () => {
  const w = await start({ replies: [turn(doing(view('index.html', 1, 1), 'Revisando'), fin('ok'))], ttl: 100 });
  try {
    await w.send();
    assert.deepEqual((await w.progress()).body.steps, ['Leyendo tu sitio', 'Revisando']);
    const other = await w.progress(RUN, { 'x-user': 'u2' });
    assert.equal(other.status, 404);
    assert.equal(JSON.stringify(other.body).includes('Revisando'), false);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual((await w.progress()).body, { steps: [], kinds: [], done: false });
  } finally { w.close(); }
});

test('un runId inválido se ignora; uno ajeno no se pisa y el retoque funciona igual', async () => {
  const w = await start({ replies: [turn(doing(view('index.html', 1, 1), 'Uno'), fin('a')), turn(doing(view('index.html', 1, 1), 'Dos'), fin('b')), turn(fin('c')), turn(fin('d'))], ttl: 60000 });
  try {
    assert.equal((await w.send('corto')).status, 200);                       // menos de 8 caracteres
    assert.deepEqual((await w.progress('corto')).body, { steps: [], kinds: [], done: false });
    assert.equal((await w.send(RUN)).status, 200);
    assert.deepEqual((await w.progress()).body.steps, ['Leyendo tu sitio', 'Dos']);
    assert.equal((await w.send(RUN)).status, 200);                           // mismo runId otra vez: no se pisa
    assert.deepEqual((await w.progress()).body.steps, ['Leyendo tu sitio', 'Dos']);
    assert.equal((await w.send(null)).status, 200);                          // sin runId, todo igual que antes
  } finally { w.close(); }
});

test('los pasos reales del servidor salen en el idioma del estudio (lang en) y no repiten el pedido del usuario', async () => {
  const w = await start({ replies: [turn(doing(rep('index.html', 'Juul 600', 'Juul 700'), 'Changing the price'), fin('Done.'))], ttl: 60000 });
  try {
    assert.equal((await w.send(RUN, 'agrega un formulario de contacto', undefined, { lang: 'en' })).status, 200);
    const steps = (await w.progress()).body.steps;
    assert.deepEqual(steps, ['Reading your site', 'Changing the price', 'Checking the files', 'Saving the changes']);
    assert.ok(!steps.some((x) => /formulario/i.test(x)));                      // ningún paso es el eco del pedido
  } finally { w.close(); }
  const es = await start({ replies: [turn(doing(rep('index.html', 'Juul 600', 'Juul 700'), 'Cambiando el precio'), fin('Listo.'))], ttl: 60000 });
  try {
    await es.send(RUN, 'cambia el precio', undefined, { lang: 'xx' });          // idioma desconocido: español
    assert.equal((await es.progress()).body.steps[0], 'Leyendo tu sitio');
  } finally { es.close(); }
});

test('E4: cada paso trae su tipo (leer, cambiar, comprobar, guardar) en el mismo orden que el texto', async () => {
  const w = await start({ replies: [turn(doing(view('index.html', 1, 1), 'Mirando el precio'), doing(rep('index.html', 'Juul 600', 'Juul 700'), 'Cambiando el precio'), fin('Listo.'))] });
  try {
    await w.send();
    const p = (await w.progress()).body;
    assert.equal(p.kinds.length, p.steps.length);
    assert.deepEqual(p.kinds, ['read', 'read', 'change', 'check', 'save']);
  } finally { w.close(); }
});

test('E4: finish.changes llega recortado (máx. 8 renglones, 140 letras, sin vacíos ni basura)', async () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ where: `Pág ${i}`, what: 'x'.repeat(300) }));
  const w = await start({ replies: [turn(rep('index.html', 'Juul 600', 'Juul 700'), call('finish', { summary: 'Listo.', changes: [{ where: 'Inicio', what: 'El botón ahora dice Pide ya' }, { where: 'x', what: '' }, 'basura', null, ...many] }))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(r.body.changes.length, 8);
    assert.deepEqual(r.body.changes[0], { where: 'Inicio', what: 'El botón ahora dice Pide ya' });
    assert.ok(r.body.changes.every((c) => c.what.length <= 140 && c.what.length > 0));
  } finally { w.close(); }
  const none = await start({ replies: [turn(rep('index.html', 'Juul 600', 'Juul 700'), fin('Listo.'))] });
  try { assert.equal('changes' in (await none.send()).body, false); } finally { none.close(); }
});
