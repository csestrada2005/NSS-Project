// IA-2: funciones de IA desde el retoque por chat (server/staticEdit.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import { registerStaticEdit, parseAiOps, planAiOps, MSG } from './staticEdit.js';

const HTML = '<html><body><p>Juul 600</p></body></html>';
const edit = (s, r) => `FILE: index.html\n<<<<<<< SEARCH\n${s}\n=======\n${r}\n>>>>>>> REPLACE\n`;
const fnBlock = (name, obj) => `AI_FUNCTION: ${name}\n${typeof obj === 'string' ? obj : JSON.stringify(obj)}\nEND_AI_FUNCTION\n`;
const FN = { kind: 'chat', instructions: 'Responde dudas del Juul.', knowledge: 'Plata $600', model: 'fast', accepts_images: false, max_output_tokens: 600 };
const row = (name, extra = {}) => ({ name, ...FN, output_schema: null, enabled: true, ...extra });
const SUM = 'SUMMARY: Listo. Puedes afinarla en Ajustes → IA.';

test('parseAiOps: función válida, JSON roto, sin END y delete', () => {
  const ok = parseAiOps(fnBlock('dudas', FN) + 'AI_FUNCTION_DELETE: viejo\n' + SUM);
  assert.deepEqual(ok.ops.map((o) => [o.action, o.name]), [['save', 'dudas'], ['delete', 'viejo']]);
  assert.deepEqual(ok.errors, []);
  assert.match(parseAiOps(fnBlock('dudas', '{roto')).errors[0], /not valid/);
  assert.match(parseAiOps('AI_FUNCTION: dudas\n{}\n' + SUM).errors[0], /END_AI_FUNCTION/);
  assert.equal(parseAiOps(fnBlock('dudas', '```json\n{"kind":"chat"}\n```')).ops.length, 1);
});

test('planAiOps: nombre inválido, extract sin esquema, 3 nuevas, delete inexistente, tope de 10, conocimiento largo', () => {
  const plan = (ops, existing = []) => planAiOps(parseAiOps(ops).ops, existing);
  assert.match(plan(fnBlock('Mal Nombre', FN)).errors[0], /nombre/i);
  assert.match(plan(fnBlock('x', { ...FN, kind: 'extract' })).errors[0], /esquema/i);
  assert.match(plan(fnBlock('a', FN) + fnBlock('b', FN) + fnBlock('c', FN)).errors.join(), /At most 2/);
  assert.match(plan('AI_FUNCTION_DELETE: nada\n').errors[0], /does not exist/);
  assert.match(plan(fnBlock('nueva', FN), Array.from({ length: 10 }, (_, i) => row(`f${i}`))).errors.join(), /at most 10/);
  assert.match(plan(fnBlock('a', { ...FN, knowledge: 'x'.repeat(6001) })).errors[0], /6000/);
  assert.match(plan(fnBlock('a', FN) + fnBlock('a', FN)).errors[0], /twice/);
  const upd = plan(fnBlock('dudas', { instructions: 'Formal.' }), [row('dudas')]);
  assert.equal(upd.errors.length, 0);
  assert.equal(upd.saves[0].value.knowledge, 'Plata $600');   // lo que no se manda se conserva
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
    callModel: async (req) => { s.calls.push(req); return { text: s.replies.shift() ?? '', usage: { input_tokens: 1, output_tokens: 1 } }; },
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

test('crear: función + widget en un solo retoque; el modelo recibe la dirección exacta', async () => {
  const w = await start({ replies: [edit('Juul 600', 'Juul 600<div id="ia"></div>') + fnBlock('dudas', FN) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.aiChanged, [{ name: 'dudas', action: 'created' }]);
    assert.match(w.s.files.get('index.html'), /id="ia"/);
    assert.equal(w.s.fns.get('dudas').model, 'fast');
    assert.match(w.s.calls[0].system[2].text, /http:\/\/app\.test\/api\/public\/site\/p1\/ai\/NAME/);
    assert.ok(w.s.calls[0].system[1].cache_control && !w.s.calls[0].system[2].cache_control);
    assert.match(w.s.logs[0], / ai=1 checks=0 auto_repair=0$/);
  } finally { w.close(); }
});

test('el modelo ve las funciones existentes (nombre, tipo, modelo y 200 letras)', async () => {
  const w = await start({ fns: [row('dudas', { instructions: 'z'.repeat(300) })], replies: ['NO_PUEDO: luego'] });
  try {
    await w.send();
    const t = w.s.calls[0].system[2].text;
    assert.match(t, /- dudas \(kind chat, model fast\): z{200}\n/);
  } finally { w.close(); }
});

test('actualizar la MISMA función, sin tocar archivos', async () => {
  const w = await start({ fns: [row('dudas')], replies: [fnBlock('dudas', { instructions: 'Más formal, invita a WhatsApp.' }) + SUM] });
  try {
    const r = await w.send('hazlo más formal');
    assert.deepEqual([r.status, r.body.aiChanged, r.body.changed], [200, [{ name: 'dudas', action: 'updated' }], []]);
    assert.equal(w.s.fns.size, 1);
    assert.match(w.s.fns.get('dudas').instructions, /formal/);
    assert.equal(w.s.fns.get('dudas').knowledge, 'Plata $600');
  } finally { w.close(); }
});

test('borrar función y widget', async () => {
  const w = await start({ fns: [row('dudas')], replies: [edit('Juul 600', 'Juul 700') + 'AI_FUNCTION_DELETE: dudas\n' + SUM] });
  try {
    const r = await w.send('quita el asistente');
    assert.deepEqual(r.body.aiChanged, [{ name: 'dudas', action: 'deleted' }]);
    assert.equal(w.s.fns.size, 0);
    assert.match(w.s.files.get('index.html'), /Juul 700/);
  } finally { w.close(); }
});

test('tope de 10: se rechaza, entra al reintento y nada se guarda', async () => {
  const ten = Array.from({ length: 10 }, (_, i) => row(`f${i}`));
  const w = await start({ fns: ten, replies: [fnBlock('otra', FN) + SUM, fnBlock('otra', FN) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 422);
    assert.equal(w.s.calls.length, 2);
    assert.match(w.s.calls[1].messages.at(-1).content, /at most 10/);
    assert.equal(w.s.fns.size, 10);
  } finally { w.close(); }
});

test('error de validación entra al reintento único y el segundo intento sí guarda', async () => {
  const w = await start({ replies: [fnBlock('Mal Nombre', FN) + SUM, edit('Juul 600', 'Juul 600!') + fnBlock('dudas', FN) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(w.s.calls[1].messages.at(-1).content, /Mal Nombre/);
    assert.deepEqual([...w.s.fns.keys()], ['dudas']);
  } finally { w.close(); }
});

test('pasarela apagada: la respuesta es fija, no se toca nada y el modelo recibe la regla', async () => {
  const w = await start({ siteAiOn: false, replies: [edit('Juul 600', 'X') + fnBlock('dudas', FN) + SUM] });
  try {
    const r = await w.send();
    assert.deepEqual(r.body, { summary: MSG.aiOff, changed: [] });
    assert.equal(w.s.fns.size, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.match(w.s.calls[0].system[2].text, /NO_PUEDO: La IA para sitios no está activada todavía\./);
  } finally { w.close(); }
});

test('apagada, un retoque normal de texto sigue funcionando', async () => {
  const w = await start({ siteAiOn: false, replies: [edit('Juul 600', 'Juul 700') + 'SUMMARY: ok'] });
  try { assert.equal((await w.send('cambia el precio')).status, 200); assert.match(w.s.files.get('index.html'), /700/); } finally { w.close(); }
});

test('fallo al guardar archivos: la creada se borra y la actualizada vuelve a su versión', async () => {
  const w = await start({
    fns: [row('vieja', { instructions: 'ORIGINAL' })], failFiles: true,
    replies: [edit('Juul 600', 'Juul 600!') + fnBlock('nueva', FN) + fnBlock('vieja', { instructions: 'CAMBIADA' }) + SUM],
  });
  try {
    const r = await w.send();
    assert.equal(r.status, 500);
    assert.deepEqual([...w.s.fns.keys()], ['vieja']);
    assert.equal(w.s.fns.get('vieja').instructions, 'ORIGINAL');
  } finally { w.close(); }
});

test('fallo al guardar una función: lo ya guardado se deshace y los archivos no cambian', async () => {
  const w = await start({ failFnSave: 2, replies: [edit('Juul 600', 'Juul 600!') + fnBlock('a', FN) + fnBlock('b', FN) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 500);
    assert.equal(w.s.fns.size, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
  } finally { w.close(); }
});
