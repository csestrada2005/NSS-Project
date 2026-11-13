// D2: el carril de edición por chat con la base del sitio (server/staticEdit.js + server/staticDbChange.js). Ejecutor de SQL FALSO.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import { registerStaticEdit, systemPrompt } from './staticEdit.js';
import { NO_BASE_MESSAGE } from './staticDbChange.js';

const HTML = '<html><body><ul id="lista"><li>Juul 600 · $600</li></ul></body></html>';
const edit = (s, r) => `FILE: index.html\n<<<<<<< SEARCH\n${s}\n=======\n${r}\n>>>>>>> REPLACE\n`;
const dbBlock = (obj) => `DB_CHANGE:\n${typeof obj === 'string' ? obj : JSON.stringify(obj)}\nEND_DB_CHANGE\n`;
const SUM = 'SUMMARY: Listo.';
const CREATE = { create_tables: [{ name: 'productos', access: 'catalog', columns: [{ name: 'nombre', type: 'text', required: true }, { name: 'precio', type: 'numeric' }] }], insert_rows: [{ table: 'productos', rows: [{ nombre: 'Juul 600', precio: 600 }] }] };

async function start({ replies = [], ready = true, schema = [], failRun = [], failFiles = false, readFails = false, accounts = false, failEnable = false } = {}) {
  const s = { files: new Map([['index.html', HTML]]), calls: [], logs: [], replies: [...replies], sqls: [], runs: 0, enables: 0, order: [], accounts };
  const repo = {
    async getProject(id) { return id === 'p1' ? { id, user_id: 'u1', kind: 'static' } : null; },
    async listSiteFiles() { return [...s.files.keys()].map((path) => ({ path, size_bytes: 1, stored_in: 'files' })); },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.files.has(p)).map((p) => [p, s.files.get(p)])); },
    async writeTexts(_p, map) { if (failFiles) throw new Error('boom'); for (const [k, v] of map) s.files.set(k, v); s.order.push('files'); },
    async setSizes() {}, async recentChat() { return []; },
  };
  const db = {
    on: () => true,
    ready: async () => { if (readFails) throw new Error('db caída'); return ready; },
    schema: async () => schema,
    run: async (_p, sql) => { s.runs++; if (failRun[s.runs - 1]) throw new Error(failRun[s.runs - 1]); s.sqls.push(sql); s.order.push('db'); },
    accountsOn: async () => s.accounts,
    enableAccounts: async () => { s.enables++; if (failEnable) throw new Error('Supabase dijo 403'); s.accounts = true; s.order.push('accounts'); },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = 'u1'; next(); });
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => true, transform, db, log: (l) => s.logs.push(l), requireOwner: async () => true,
    callModel: async (req) => { s.calls.push(req); return { text: s.replies.shift() ?? '', usage: { input_tokens: 1, output_tokens: 1 } }; },
    accumulate: () => {},
  });
  const server = http.createServer(app).listen(0);
  const send = (message = 'guarda los productos en una tabla') => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method: 'POST', path: '/api/projects/p1/static-edit', headers: { 'content-type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d) }));
    });
    rq.on('error', reject); rq.end(JSON.stringify({ message }));
  });
  return { s, send, close: () => server.close() };
}
const sysText = (call) => call.system.map((b) => b.text).join('\n');

test('con base activa: crea la tabla, mete las filas y edita el sitio; dbChanged y la línea db=', async () => {
  const w = await start({ replies: [edit('<li>Juul 600 · $600</li>', '<li data-db>cargando…</li>') + dbBlock(CREATE) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.dbChanged, [{ table: 'productos', action: 'created' }, { table: 'productos', action: 'rows_added' }]);
    assert.match(w.s.files.get('index.html'), /data-db/);
    assert.equal(w.s.sqls.length, 1);
    assert.match(w.s.sqls[0], /create table public\."productos"/);
    assert.match(w.s.sqls[0], /insert into public\."productos"/);
    assert.match(w.s.logs[0], / auto_repair=0 db=2 accounts=0$/);
  } finally { w.close(); }
});

test('el modelo recibe el esquema actual con el modo de cada tabla y las reglas; la llave de servicio no aparece en nada', async () => {
  const schema = [{ name: 'pedidos', access: 'inbox', columns: [{ name: 'cliente', type: 'text', required: true }] }];
  const w = await start({ schema, replies: ['NO_PUEDO: luego'] });
  try {
    await w.send();
    const t = sysText(w.s.calls[0]);
    assert.match(t, /pedidos \[inbox\]: cliente text required/);
    assert.match(t, /window\.wyrdDb already exists/);
    assert.doesNotMatch(t, /service_role|SERVICE_ROLE|eyJ/);
    assert.doesNotMatch(systemPrompt(false, { dbOn: true }), /needs a database/);
    assert.match(systemPrompt(false, { dbOn: false }), /needs a database/);
    assert.match(systemPrompt(true, { dbOn: true }), /Google forms/);
  } finally { w.close(); }
});

test('sin base activa: el modelo solo recibe la regla de NO_PUEDO, y si emite DB_CHANGE igual no se toca nada', async () => {
  const w = await start({ ready: false, replies: [dbBlock(CREATE) + SUM] });
  try {
    assert.match(sysText((await (async () => { const x = await start({ ready: false, replies: ['NO_PUEDO: x'] }); await x.send(); const c = x.s.calls[0]; x.close(); return c; })())), /has NO database yet/);
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(r.body.summary, NO_BASE_MESSAGE);
    assert.deepEqual(r.body.changed, []);
    assert.equal(w.s.runs, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
  } finally { w.close(); }
});

test('DB_CHANGE inválido: nada se toca; el error vuelve al modelo y el único reintento puede arreglarlo', async () => {
  const bad = { create_tables: [{ name: 'Mal Nombre', access: 'catalog', columns: [{ name: 'a', type: 'text' }] }] };
  const w = await start({ replies: [dbBlock(bad) + SUM, edit('<li>Juul 600 · $600</li>', '<li data-db>x</li>') + dbBlock(CREATE) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(JSON.stringify(w.s.calls[1].messages), /not valid: use lowercase/);
    assert.equal(w.s.runs, 1);
    assert.match(w.s.files.get('index.html'), /data-db/);
  } finally { w.close(); }
});

test('si la base rechaza el cambio NO se guarda nada del sitio; el error entra al reintento (sin llaves) y, si falla otra vez, 422', async () => {
  const w = await start({ failRun: ['relation "productos" already exists', 'otra vez'], replies: [edit('<li>Juul 600 · $600</li>', '<li>1</li>') + dbBlock(CREATE) + SUM, edit('<li>Juul 600 · $600</li>', '<li>2</li>') + dbBlock(CREATE) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 422);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.match(JSON.stringify(w.s.calls[1].messages), /database rejected the change \(nothing was saved\): relation \\"productos\\" already exists/);
    assert.equal(w.s.sqls.length, 0);
  } finally { w.close(); }
  const ok = await start({ failRun: ['falló la primera'], replies: [edit('<li>Juul 600 · $600</li>', '<li>1</li>') + dbBlock(CREATE) + SUM, edit('<li>Juul 600 · $600</li>', '<li>2</li>') + dbBlock(CREATE) + SUM] });
  try {
    assert.equal((await ok.send()).status, 200);                    // el reintento sí lo logra
    assert.match(ok.s.files.get('index.html'), /<li>2<\/li>/);
    assert.equal(ok.s.sqls.length, 1);
  } finally { ok.close(); }
});

test('si los archivos fallan DESPUÉS de la base: el sitio queda como estaba y el mensaje dice que las tablas SÍ se crearon', async () => {
  const w = await start({ failFiles: true, replies: [edit('<li>Juul 600 · $600</li>', '<li>1</li>') + dbBlock(CREATE) + SUM] });
  try {
    const r = await w.send();
    assert.equal(r.status, 500);
    assert.match(r.body.error, /tablas de la base de datos SÍ se crearon/);
    assert.equal(w.s.sqls.length, 1);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.match(w.s.logs[0], /result=save_failed/);
  } finally { w.close(); }
});

test('un cambio solo de tablas (sin tocar archivos) vale; con solo archivos y sin DB_CHANGE no se toca la base', async () => {
  const w = await start({ replies: [dbBlock(CREATE) + SUM] });
  try {
    const r = await w.send('solo crea la tabla');
    assert.deepEqual([r.status, r.body.changed], [200, []]);
    assert.equal(w.s.sqls.length, 1);
  } finally { w.close(); }
  const f = await start({ replies: [edit('<li>Juul 600 · $600</li>', '<li>9</li>') + SUM] });
  try {
    const r = await f.send('cambia el precio');
    assert.deepEqual([r.status, r.body.dbChanged], [200, []]);
    assert.equal(f.s.runs, 0);
  } finally { f.close(); }
});

test('NO_PUEDO del modelo (borrar tabla, cuentas de usuario) pasa tal cual y no toca nada', async () => {
  const w = await start({ replies: ['NO_PUEDO: Eso todavía se hace desde Ajustes → Base de datos.'] });
  try {
    const r = await w.send('borra la tabla de pedidos');
    assert.equal(r.body.summary, 'Eso todavía se hace desde Ajustes → Base de datos.');
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
});

test('si la base del sitio no se puede leer, 502 claro y el modelo ni se llama', async () => {
  const w = await start({ readFails: true, replies: ['x'] });
  try {
    const r = await w.send();
    assert.equal(r.status, 502);
    assert.equal(r.body.code, 'DB_UNREADABLE');
    assert.equal(w.s.calls.length, 0);
  } finally { w.close(); }
});

test('una petición que viola reglas del brief (borrar, más de 3 tablas, cambiar acceso) se rechaza antes de tocar la base', async () => {
  const w = await start({ replies: [dbBlock({ drop_tables: ['productos'] }) + SUM, dbBlock({ drop_tables: ['productos'] }) + SUM] });
  try {
    assert.equal((await w.send('borra productos')).status, 422);
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
});

// ============================ D3: cuentas en el retoque ============================
const AUTH_CODE = (extra = '') => edit('<ul id="lista">', `<ul id="lista"><button id="entrar" onclick="wyrdDb.auth.signInWithPassword({email:'a',password:'b'})">Entrar</button>${extra}`);
const USER_TABLE = { accounts: true, create_tables: [{ name: 'pedidos', access: 'user', columns: [{ name: 'total', type: 'integer' }] }] };

test('D3: con cuentas apagadas, «accounts»: true las enciende ANTES de tocar la base y de guardar los archivos (orden cuentas → base → archivos)', async () => {
  const w = await start({ replies: [AUTH_CODE() + dbBlock(USER_TABLE) + SUM] });
  try {
    const r = await w.send('agrega registro y que cada cliente vea sus pedidos');
    assert.equal(r.status, 200);
    assert.deepEqual(w.s.order, ['accounts', 'db', 'files']);
    assert.equal(r.body.accountsEnabled, true);
    assert.deepEqual(r.body.dbChanged, [{ table: 'pedidos', action: 'created' }]);
    assert.match(w.s.sqls[0], /create policy wyrd_user_select/);
    assert.match(w.s.logs[0], / db=1 accounts=1$/);
    assert.match(sysText(w.s.calls[0]), /Accounts are currently OFF/);
  } finally { w.close(); }
});

test('D3: código que usa wyrdDb.auth SIN cuentas ni «accounts» en el cambio se rechaza antes de tocar nada; el reintento con «accounts» sí pasa', async () => {
  const w = await start({ replies: [AUTH_CODE() + SUM, AUTH_CODE() + dbBlock({ accounts: true }) + SUM] });
  try {
    const r = await w.send('agrega entrar');
    assert.equal(r.status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(JSON.stringify(w.s.calls[1].messages), /uses wyrdDb\.auth but accounts are OFF/);
    assert.deepEqual(w.s.order, ['accounts', 'files']);          // un cambio de solo cuentas: sin base
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
  const nope = await start({ replies: [AUTH_CODE() + SUM, AUTH_CODE() + SUM] });
  try {
    assert.equal((await nope.send('agrega entrar')).status, 422);
    assert.deepEqual(nope.s.order, []);
    assert.equal(nope.s.enables, 0);
    assert.equal(nope.s.files.get('index.html'), HTML);
  } finally { nope.close(); }
});

test('D3: con cuentas YA encendidas no se vuelven a encender, y el código con wyrdDb.auth pasa solo', async () => {
  const w = await start({ accounts: true, replies: [AUTH_CODE() + dbBlock(USER_TABLE) + SUM] });
  try {
    const r = await w.send('agrega que cada cliente vea sus pedidos');
    assert.equal(r.status, 200);
    assert.equal(w.s.enables, 0);
    assert.equal(r.body.accountsEnabled, undefined);
    assert.match(sysText(w.s.calls[0]), /Accounts are currently ON/);
    assert.match(w.s.logs[0], / accounts=1$/);
  } finally { w.close(); }
  const plain = await start({ accounts: true, replies: [edit('<li>Juul 600 · $600</li>', '<li>1</li>') + SUM] });
  try { assert.equal((await plain.send('cambia')).status, 200); } finally { plain.close(); }
});

test('D3: si Supabase no deja encender las cuentas NO se toca la base ni los archivos; el error entra al reintento', async () => {
  const w = await start({ failEnable: true, replies: [AUTH_CODE() + dbBlock(USER_TABLE) + SUM, AUTH_CODE() + dbBlock(USER_TABLE) + SUM] });
  try {
    const r = await w.send('agrega registro');
    assert.equal(r.status, 422);
    assert.equal(w.s.enables, 2);
    assert.deepEqual(w.s.order, []);
    assert.equal(w.s.runs, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.match(JSON.stringify(w.s.calls[1].messages), /Accounts could not be turned on \(nothing was saved\)/);
  } finally { w.close(); }
});

test('D3: una tabla «user» sin «accounts», con filas desde el chat, o con user_id declarado se rechaza sin tocar nada', async () => {
  const bad = [
    { create_tables: [{ name: 'pedidos', access: 'user', columns: [{ name: 'total', type: 'integer' }] }] },
    { accounts: true, create_tables: [{ name: 'pedidos', access: 'user', columns: [{ name: 'total', type: 'integer' }] }], insert_rows: [{ table: 'pedidos', rows: [{ total: 1 }] }] },
    { accounts: true, create_tables: [{ name: 'pedidos', access: 'user', columns: [{ name: 'user_id', type: 'uuid' }] }] },
  ];
  for (const change of bad) {
    const w = await start({ replies: [dbBlock(change) + SUM, dbBlock(change) + SUM] });
    try {
      assert.equal((await w.send('x')).status, 422);
      assert.equal(w.s.enables + w.s.runs, 0);
    } finally { w.close(); }
  }
});

test('D3: si los archivos fallan tras las cuentas (sin tablas) el mensaje dice que las cuentas SÍ se encendieron', async () => {
  const w = await start({ failFiles: true, replies: [AUTH_CODE() + dbBlock({ accounts: true }) + SUM] });
  try {
    const r = await w.send('agrega entrar');
    assert.equal(r.status, 500);
    assert.match(r.body.error, /las cuentas SÍ se encendieron/);
    assert.equal(w.s.accounts, true);
  } finally { w.close(); }
});

test('D3: el modelo recibe el SUMMARY con el aviso fijo de la vista previa y las dos frases de NO_PUEDO (roles; Google y correo)', async () => {
  const w = await start({ replies: ['NO_PUEDO: x'] });
  try {
    await w.send('x');
    const t = sysText(w.s.calls[0]);
    assert.match(t, /En la vista previa la sesión no se conserva al recargar; en el sitio publicado sí\./);
    assert.match(t, /Eso necesita roles de administrador/);
    assert.match(t, /Eso llega en un siguiente bloque: correo y Google\./);
  } finally { w.close(); }
});
