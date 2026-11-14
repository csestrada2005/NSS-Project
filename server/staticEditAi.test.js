// IA-2: funciones de IA desde el retoque por chat (server/staticEdit.js), con herramientas (B5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import { registerStaticEdit, planAiOps, aiSystemText, systemPrompt, MSG } from './staticEdit.js';
import { rep, fin, cannot, call, turn } from './staticEditKit.js';

const HTML = '<html><body><p>Juul 600</p></body></html>';
const FN = { kind: 'chat', instructions: 'Responde dudas del Juul.', knowledge: 'Plata $600', model: 'fast', accepts_images: false, max_output_tokens: 600 };
const row = (name, extra = {}) => ({ name, ...FN, output_schema: null, enabled: true, ...extra });
const fn = (name, obj = FN) => call('ai_function', { name, ...obj });
const del = (name) => call('ai_function_delete', { name });
const FINE = 'Puedes afinarla en Ajustes → IA.';
const save = (name, raw) => ({ action: 'save', name, raw });

test('planAiOps: nombre inválido, extract sin esquema, 3 nuevas, delete inexistente, tope de 10, conocimiento largo', () => {
  const plan = (ops, existing = []) => planAiOps(ops, existing);
  assert.match(plan([save('Mal Nombre', FN)]).errors[0], /nombre/i);
  assert.match(plan([save('x', { ...FN, kind: 'extract' })]).errors[0], /esquema/i);
  assert.match(plan([save('a', FN), save('b', FN), save('c', FN)]).errors.join(), /At most 2/);
  assert.match(plan([{ action: 'delete', name: 'nada' }]).errors[0], /does not exist/);
  assert.match(plan([save('nueva', FN)], Array.from({ length: 10 }, (_, i) => row(`f${i}`))).errors.join(), /at most 10/);
  assert.match(plan([save('a', { ...FN, knowledge: 'x'.repeat(6001) })]).errors[0], /6000/);
  assert.match(plan([save('a', FN), save('a', FN)]).errors[0], /twice/);
  const upd = plan([save('dudas', { instructions: 'Formal.' })], [row('dudas')]);
  assert.equal(upd.errors.length, 0);
  assert.equal(upd.saves[0].value.knowledge, 'Plata $600');   // lo que no se manda se conserva
});

test('aiSystemText: apagada no manda nada; encendida describe las herramientas y la frase de Ajustes → IA solo para cambios de IA', () => {
  assert.equal(aiSystemText({ on: false, base: 'x', existing: [] }), '');
  const t = aiSystemText({ on: true, base: 'http://a/api', existing: [] });
  assert.match(t, /ai_function \{ name/);
  assert.match(t, /Never write that sentence when no AI function changed/);
  assert.doesNotMatch(t, /AI_FUNCTION|SEARCH|SUMMARY|NO_PUEDO/);
  assert.match(systemPrompt(false, { aiOn: false }), /La IA para sitios no está activada todavía\./);
  assert.doesNotMatch(systemPrompt(false, { aiOn: true }), /La IA para sitios/);
});

async function start({ siteAiOn = true, fns = [], replies = [], failFiles = false, failFnSave = 0 } = {}) {
  const s = { files: new Map([['index.html', HTML]]), fns: new Map(fns.map((f) => [f.name, f])), calls: [], logs: [], replies: [...replies], saves: 0 };
  const repo = {
    async getProject(id) { return id === 'p1' ? { id, user_id: 'u1', kind: 'static' } : null; },
    async listSiteFiles() { return [...s.files.keys()].map((path) => ({ path, size_bytes: 1, stored_in: 'files' })); },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.files.has(p)).map((p) => [p, s.files.get(p)])); },
    async writeTexts(_p, map) { if (failFiles) throw new Error('boom'); for (const [k, v] of map) s.files.set(k, v); },
    async setSizes() {}, async recentChat() { return []; },
  };
  const fnRepo = {
    async listFns() { return [...s.fns.values()]; },
    async saveFn(_p, v) { if (++s.saves <= failFnSave) throw new Error('fn boom'); s.fns.set(v.name, { ...v }); return v; },
    async deleteFn(_p, name) { s.fns.delete(name); },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = 'u1'; next(); });
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => true, transform, log: (l) => s.logs.push(l), requireOwner: async () => true,
    callModel: async (req) => { s.calls.push(req); return { content: s.replies.shift() ?? [], usage: { input_tokens: 1, output_tokens: 1 } }; },
    accumulate: () => {},
    siteAi: { on: () => siteAiOn, repo: () => fnRepo, appUrl: () => 'http://app.test/' },
  });
  const server = http.createServer(app).listen(0);
  const send = (message = 'agrega un asistente') => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method: 'POST', path: '/api/projects/p1/static-edit', headers: { 'content-type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d) }));
    });
    rq.on('error', reject); rq.end(JSON.stringify({ message }));
  });
  return { s, send, close: () => server.close() };
}

test('crear: función + widget en un solo retoque; el modelo recibe la dirección exacta; la frase de Ajustes → IA va una sola vez', async () => {
  const w = await start({ replies: [turn(rep('index.html', 'Juul 600', 'Juul 600<div id="ia"></div>'), fn('dudas'), fin(`Listo. ${FINE}`))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.aiChanged, [{ name: 'dudas', action: 'created' }]);
    assert.equal(r.body.summary, `Listo. ${FINE}`);
    assert.match(w.s.files.get('index.html'), /id="ia"/);
    assert.equal(w.s.fns.get('dudas').model, 'fast');
    assert.match(w.s.calls[0].system[2].text, /http:\/\/app\.test\/api\/public\/site\/p1\/ai\/NAME/);
    assert.ok(w.s.calls[0].system[1].cache_control && !w.s.calls[0].system[2].cache_control);
    assert.match(w.s.logs[0], / ai=1 checks=0 auto_repair=0$/);
  } finally { w.close(); }
});

test('la frase «Puedes afinarla en Ajustes → IA.» se agrega si el modelo la olvidó y se quita si no hubo cambio de IA', async () => {
  const a = await start({ replies: [turn(fn('dudas'), fin('Listo.'))] });
  const b = await start({ replies: [turn(rep('index.html', 'Juul 600', 'Juul 700'), fin(`Cambié el precio. ${FINE}`))] });
  try {
    assert.equal((await a.send()).body.summary, `Listo. ${FINE}`);
    assert.equal((await b.send('cambia el precio')).body.summary, 'Cambié el precio.');
  } finally { a.close(); b.close(); }
});

test('el modelo ve las funciones existentes (nombre, tipo, modelo y 200 letras)', async () => {
  const w = await start({ fns: [row('dudas', { instructions: 'z'.repeat(300) })], replies: [turn(cannot('luego'))] });
  try {
    await w.send();
    const t = w.s.calls[0].system[2].text;
    assert.match(t, /- dudas \(kind chat, model fast\): z{200}\n/);
    assert.deepEqual(w.s.calls[0].tools.map((x) => x.name).filter((n) => n.startsWith('ai_')), ['ai_function', 'ai_function_delete']);
  } finally { w.close(); }
});

test('actualizar la MISMA función, sin tocar archivos', async () => {
  const w = await start({ fns: [row('dudas')], replies: [turn(fn('dudas', { instructions: 'Más formal, invita a WhatsApp.' }), fin('Listo.'))] });
  try {
    const r = await w.send('hazlo más formal');
    assert.deepEqual([r.status, r.body.aiChanged, r.body.changed], [200, [{ name: 'dudas', action: 'updated' }], []]);
    assert.equal(w.s.fns.size, 1);
    assert.match(w.s.fns.get('dudas').instructions, /formal/);
    assert.equal(w.s.fns.get('dudas').knowledge, 'Plata $600');
  } finally { w.close(); }
});

test('borrar función y widget', async () => {
  const w = await start({ fns: [row('dudas')], replies: [turn(rep('index.html', 'Juul 600', 'Juul 700'), del('dudas'), fin('Listo.'))] });
  try {
    const r = await w.send('quita el asistente');
    assert.deepEqual(r.body.aiChanged, [{ name: 'dudas', action: 'deleted' }]);
    assert.equal(w.s.fns.size, 0);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
    assert.doesNotMatch(r.body.summary, /afinarla/);
  } finally { w.close(); }
});

test('tope de 10: se rechaza al momento y nada se guarda', async () => {
  const ten = Array.from({ length: 10 }, (_, i) => row(`f${i}`));
  const w = await start({ fns: ten, replies: [turn(fn('otra')), turn(cannot('no'))] });
  try {
    await w.send();
    assert.match(JSON.stringify(w.s.calls[1].messages.at(-1).content), /at most 10/);
    assert.equal(w.s.fns.size, 10);
  } finally { w.close(); }
});

test('un error de validación se corrige en el mismo ciclo: la segunda llamada sí guarda', async () => {
  const w = await start({ replies: [turn(fn('Mal Nombre')), turn(rep('index.html', 'Juul 600', 'Juul 600!'), fn('dudas'), fin('Listo.'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(JSON.stringify(w.s.calls[1].messages.at(-1).content), /Mal Nombre/);
    assert.deepEqual([...w.s.fns.keys()], ['dudas']);
  } finally { w.close(); }
});

test('pasarela apagada: el modelo no recibe las herramientas de IA, sí la negativa en el prompt, y si las llama se le dice que no existen', async () => {
  const w = await start({ siteAiOn: false, replies: [turn(fn('dudas'), cannot(MSG.aiOff))] });
  try {
    const r = await w.send();
    assert.deepEqual(r.body, { summary: MSG.aiOff, changed: [] });
    assert.equal(w.s.fns.size, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.ok(!w.s.calls[0].tools.some((t) => t.name.startsWith('ai_')));
    assert.match(w.s.calls[0].system[0].text, /La IA para sitios no está activada todavía\./);
  } finally { w.close(); }
});

test('apagada, un retoque normal de texto sigue funcionando', async () => {
  const w = await start({ siteAiOn: false, replies: [turn(rep('index.html', 'Juul 600', 'Juul 700'), fin('ok'))] });
  try { assert.equal((await w.send('cambia el precio')).status, 200); assert.match(w.s.files.get('index.html'), /700/); } finally { w.close(); }
});

test('fallo al guardar archivos: la creada se borra y la actualizada vuelve a su versión', async () => {
  const w = await start({
    fns: [row('vieja', { instructions: 'ORIGINAL' })], failFiles: true,
    replies: [turn(rep('index.html', 'Juul 600', 'Juul 600!'), fn('nueva'), fn('vieja', { instructions: 'CAMBIADA' }), fin('Listo.'))],
  });
  try {
    const r = await w.send();
    assert.equal(r.status, 500);
    assert.deepEqual([...w.s.fns.keys()], ['vieja']);
    assert.equal(w.s.fns.get('vieja').instructions, 'ORIGINAL');
  } finally { w.close(); }
});

test('fallo al guardar una función: lo ya guardado se deshace y los archivos no cambian', async () => {
  const w = await start({ failFnSave: 2, replies: [turn(rep('index.html', 'Juul 600', 'Juul 600!'), fn('a'), fn('b'), fin('Listo.'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 500);
    assert.equal(w.s.fns.size, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
  } finally { w.close(); }
});
