// B5.1: el editor lee (read_rows) y cambia (update_rows) filas que ya existen, solo en tablas Catálogo y Privada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import { registerStaticEdit } from './staticEdit.js';
import { planRowsRead, planRowUpdates } from './staticDbChange.js';
import { rep, fin, cannot, call, turn } from './staticEditKit.js';

const HTML = '<html><body><li>Juul 600</li></body></html>';
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const col = (name, type = 'text') => ({ name, type, required: false });
const SCHEMA = [
  { name: 'productos', access: 'catalog', columns: [col('id', 'uuid'), col('created_at', 'timestamptz'), col('nombre'), col('precio', 'numeric')] },
  { name: 'notas', access: 'private', columns: [col('id', 'uuid'), col('texto')] },
  { name: 'pedidos', access: 'inbox', columns: [col('id', 'uuid'), col('cliente')] },
  { name: 'mios', access: 'user', columns: [col('id', 'uuid'), col('user_id', 'uuid'), col('total', 'integer')] },
  { name: 'recetas', access: 'members', columns: [col('id', 'uuid'), col('titulo')] },
];
const ROWS = { productos: [{ id: ID1, nombre: 'Juul', precio: 600 }, { id: ID2, nombre: 'x'.repeat(900), precio: 10 }], notas: [{ id: ID1, texto: 'hola' }], pedidos: [{ id: ID1, cliente: 'Ana' }], mios: [{ id: ID1 }], recetas: [{ id: ID1 }] };
const readR = (table, limit) => call('read_rows', { table, limit });
const updR = (table, changes) => call('update_rows', { table, changes });
const mkId = (i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`;

test('planRowsRead y planRowUpdates: modos, columnas protegidas y tipos', () => {
  assert.equal(planRowsRead({ table: 'productos' }, SCHEMA).readable, true);
  assert.equal(planRowsRead({ table: 'notas' }, SCHEMA).readable, true);
  for (const t of ['pedidos', 'mios', 'recetas']) assert.equal(planRowsRead({ table: t }, SCHEMA).readable, false);
  assert.match(planRowsRead({ table: 'nada' }, SCHEMA).error, /does not exist/);
  assert.match(planRowsRead({ table: 'productos', limit: 7 }, SCHEMA).sql, /limit 7$/);
  assert.match(planRowsRead({ table: 'productos', limit: 9999 }, SCHEMA).sql, /limit 50$/);
  const ok = planRowUpdates({ table: 'productos', changes: [{ id: ID1, set: { precio: 5, nombre: "o'rly" } }] }, SCHEMA);
  assert.deepEqual(ok.errors, []);
  assert.match(ok.sql, /update public\."productos" set "precio" = 5 where id = E'11111111/);
  assert.match(ok.sql, /E'o''rly'/);                                        // el valor se escapa, no se pega
  assert.match(planRowUpdates({ table: 'mios', changes: [{ id: ID1, set: { user_id: ID2 } }] }, SCHEMA).errors[0], /user tables/);
  assert.match(planRowUpdates({ table: 'productos', changes: [{ id: ID1, set: { user_id: ID2 } }] }, SCHEMA).errors[0], /"user_id" cannot be changed/);
});

async function start({ schema = SCHEMA, rowStore = ROWS, ready = true, replies = [] } = {}) {
  const s = { files: new Map([['index.html', HTML]]), calls: [], logs: [], replies: [...replies], sqls: [], queries: [], runs: 0, order: [] };
  const repo = {
    async getProject(id) { return id === 'p1' ? { id, user_id: 'u1', kind: 'static' } : null; },
    async listSiteFiles() { return [...s.files.keys()].map((path) => ({ path, size_bytes: 1, stored_in: 'files' })); },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.files.has(p)).map((p) => [p, s.files.get(p)])); },
    async writeTexts(_p, map) { for (const [k, v] of map) s.files.set(k, v); s.order.push('files'); },
    async setSizes() {}, async recentChat() { return []; },
  };
  const db = {
    on: () => true, ready: async () => ready, schema: async () => schema, accountsOn: async () => false,
    run: async (_p, sql) => { s.runs++; s.sqls.push(sql); s.order.push('db'); },
    query: async (_p, sql) => {
      s.queries.push(sql);
      const table = /public\."([^"]+)"/.exec(sql)?.[1];
      const rows = rowStore[table] ?? [];
      if (/count\(\*\)/.test(sql)) return [{ n: rows.length }];
      if (/^select id::text/.test(sql)) return rows.filter((r) => sql.includes(r.id)).map((r) => ({ id: r.id }));
      return rows;
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = 'u1'; next(); });
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => true, transform, db, log: (l) => s.logs.push(l), requireOwner: async () => true,
    callModel: async (req) => { s.calls.push(req); return { content: s.replies.shift() ?? [], usage: { input_tokens: 1, output_tokens: 1 } }; },
    accumulate: () => {},
  });
  const server = http.createServer(app).listen(0);
  const send = (message = 'el juul cuesta 700') => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method: 'POST', path: '/api/projects/p1/static-edit', headers: { 'content-type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d) }));
    });
    rq.on('error', reject); rq.end(JSON.stringify({ message }));
  });
  return { s, send, close: () => server.close() };
}
const outs = (c) => c.messages.at(-1).content.map((r) => r.content);

test('read_rows: catalog y private devuelven filas (valores recortados a 500); inbox, user y members solo columnas y número de filas', async () => {
  const w = await start({ replies: [turn(readR('productos'), readR('notas'), readR('pedidos'), readR('mios'), readR('recetas'), readR('nada')), turn(fin('ok'))] });
  try {
    await w.send();
    const out = outs(w.s.calls[1]);
    assert.match(out[0], /^productos \[id uuid, created_at timestamptz, nombre text, precio numeric\]: 2 rows\n/);
    assert.match(out[0], /Juul/);
    assert.ok(out[0].includes(`${'x'.repeat(500)}…`) && !out[0].includes('x'.repeat(501)));
    assert.match(out[1], /hola/);
    for (const k of [2, 3, 4]) { assert.match(out[k], /keeps visitors' data; it is not read from the editor\. 1 rows\./); assert.doesNotMatch(out[k], /Ana/); }
    assert.match(out[5], /does not exist/);
    assert.ok(w.s.queries[0].includes('limit 50'));
  } finally { w.close(); }
  const lim = await start({ replies: [turn(readR('productos', 500), readR('productos', 3)), turn(fin('ok'))] });
  try { await lim.send(); assert.ok(lim.s.queries[0].includes('limit 50') && lim.s.queries[1].includes('limit 3')); } finally { lim.close(); }
});

test('las herramientas de filas solo existen con base activa y el prompt explica dónde vive el dato', async () => {
  const on = await start({ replies: [turn(fin('x'))] });
  const off = await start({ ready: false, replies: [turn(fin('x'))] });
  try {
    await on.send(); await off.send();
    assert.ok(['read_rows', 'update_rows'].every((n) => on.s.calls[0].tools.some((t) => t.name === n)));
    assert.ok(!off.s.calls[0].tools.some((t) => /_rows$/.test(t.name)));
    assert.match(on.s.calls[0].system.map((b) => b.text).join('\n'), /DATA THAT LIVES IN TABLES/);
    assert.doesNotMatch(on.s.calls[0].system[0].text, /haz clic en la celda/);
  } finally { on.close(); off.close(); }
});

test('update_rows: se valida al momento y se ejecuta al final, en la MISMA ejecución que db_change y antes de guardar archivos; rows= cuenta filas, no valores', async () => {
  const w = await start({ replies: [turn(
    updR('productos', [{ id: ID1, set: { precio: 700, nombre: 'Juul 700' } }]),
    rep('index.html', 'Juul 600', 'Juul 700'),
    call('db_change', { create_tables: [{ name: 'extras', access: 'catalog', columns: [{ name: 'a', type: 'text' }] }] }),
    fin('Listo: lo cambié en la base.'),
  )] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(r.body.rowsChanged, 1);
    assert.equal(w.s.runs, 1);                                               // una sola ejecución = una transacción
    assert.match(w.s.sqls[0], /create table public\."extras"[\s\S]*update public\."productos" set "precio" = 700/);
    assert.match(w.s.sqls[0], /set "nombre" = E'Juul 700'/);
    assert.deepEqual(w.s.order, ['db', 'files']);
    assert.match(w.s.logs[0], / db=1 accounts=0 roles=0 rows=1$/);
    assert.doesNotMatch(w.s.logs[0], /Juul|700/);
  } finally { w.close(); }
  const only = await start({ replies: [turn(updR('notas', [{ id: ID1, set: { texto: 'nuevo' } }]), fin('ok'))] });
  try {
    const r = await only.send();
    assert.deepEqual([r.status, r.body.changed], [200, []]);
    assert.equal(only.s.runs, 1);
  } finally { only.close(); }
  const never = await start({ replies: [turn(updR('productos', [{ id: ID1, set: { precio: 1 } }]), cannot('mejor no'))] });
  try { await never.send(); assert.equal(never.s.runs, 0); } finally { never.close(); }
});

test('update_rows rechaza: modo no permitido, columnas protegidas, tipos, ids inválidos o inexistentes, más de 50 filas', async () => {
  const many = Array.from({ length: 51 }, (_, i) => ({ id: mkId(i), set: { precio: 1 } }));
  const w = await start({ replies: [turn(
    updR('pedidos', [{ id: ID1, set: { cliente: 'x' } }]),
    updR('mios', [{ id: ID1, set: { total: 1 } }]),
    updR('recetas', [{ id: ID1, set: { titulo: 'x' } }]),
    updR('productos', [{ id: ID1, set: { id: ID2 } }]),
    updR('productos', [{ id: ID1, set: { created_at: '2020-01-01T00:00:00Z' } }]),
    updR('productos', [{ id: ID1, set: { precio: 'caro' } }]),
    updR('productos', [{ id: 'no-es-uuid', set: { precio: 1 } }]),
    updR('productos', [{ id: ID1, set: { inventada: 1 } }]),
    updR('productos', [{ id: '33333333-3333-4333-8333-333333333333', set: { precio: 1 } }]),
    updR('productos', many),
    updR('productos', []),
    updR('nada', [{ id: ID1, set: { a: 1 } }]),
  ), turn(cannot('no'))] });
  try {
    await w.send();
    const out = outs(w.s.calls[1]);
    assert.equal(out.length, 12);
    assert.ok(out.every((o) => !/^ok/.test(o)));
    assert.match(out[0], /inbox tables hold data from visitors/);
    assert.match(out[1], /user tables/); assert.match(out[2], /members tables/);
    assert.match(out[3], /"id" cannot be changed/); assert.match(out[4], /"created_at" cannot be changed/);
    assert.match(out[5], /plain number/); assert.match(out[6], /row id is not valid/); assert.match(out[7], /does not exist or cannot be changed/);
    assert.match(out[8], /do not exist/); assert.match(out[9], /At most 50 rows/); assert.match(out[10], /non-empty array/); assert.match(out[11], /does not exist/);
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
});

test('el tope de 50 filas cuenta TODAS las llamadas del retoque', async () => {
  const mk = (a, b) => Array.from({ length: b - a }, (_, i) => ({ id: mkId(a + i), set: { precio: 1 } }));
  const store = { productos: mk(0, 60).map((c) => ({ id: c.id })) };
  const w = await start({ rowStore: store, replies: [turn(updR('productos', mk(0, 30)), updR('productos', mk(30, 60))), turn(fin('x'))] });
  try {
    await w.send();
    const out = outs(w.s.calls[1]);
    assert.match(out[0], /^ok \(30 rows/); assert.match(out[1], /At most 50 rows/);
    assert.match(w.s.logs[0], / rows=30$/);
  } finally { w.close(); }
});
