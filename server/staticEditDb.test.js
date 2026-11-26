// D2/D3: el carril de edición por chat con la base del sitio (server/staticEdit.js + server/staticDbChange.js), con herramientas (B5). Ejecutor de SQL FALSO.
import { shapeSchema } from './staticDbChange.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { transform } from 'esbuild';
import { registerStaticEdit, systemPrompt } from './staticEdit.js';
import { NO_BASE_MESSAGE } from './staticDbChange.js';
import { rep, fin, cannot, call, turn } from './staticEditKit.js';

const HTML = '<html><body><ul id="lista"><li>Juul 600 · $600</li></ul></body></html>';
const LI = '<li>Juul 600 · $600</li>';
const dbc = (obj) => call('db_change', obj);
const CREATE = { create_tables: [{ name: 'productos', access: 'catalog', columns: [{ name: 'nombre', type: 'text', required: true }, { name: 'precio', type: 'numeric' }] }], insert_rows: [{ table: 'productos', rows: [{ nombre: 'Juul 600', precio: 600 }] }] };

async function start({ replies = [], ready = true, schema = [], failRun = [], failFiles = false, readFails = false, accounts = false, failEnable = false, services = undefined, findings = null } = {}) {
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
    ...(findings ? { securityFindings: async () => findings } : {}),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = 'u1'; next(); });
  registerStaticEdit(app, {
    repo: () => repo, enabled: () => true, transform, db, log: (l) => s.logs.push(l), requireOwner: async () => true,
    ...(services ? { services } : {}),
    callModel: async (req) => { s.calls.push(req); return { content: s.replies.shift() ?? [], usage: { input_tokens: 1, output_tokens: 1 } }; },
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
const sysText = (c) => c.system.map((b) => b.text).join('\n');
const results = (c) => JSON.stringify(c.messages.at(-1).content);

test('con base activa: crea la tabla, mete las filas y edita el sitio; dbChanged y la línea db=', async () => {
  const w = await start({ replies: [turn(rep('index.html', LI, '<li data-db>cargando…</li>'), dbc(CREATE), fin('Listo.'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.dbChanged, [{ table: 'productos', action: 'created' }, { table: 'productos', action: 'rows_added' }]);
    assert.match(w.s.files.get('index.html'), /data-db/);
    assert.equal(w.s.sqls.length, 1);
    assert.match(w.s.sqls[0], /create table public\."productos"/);
    assert.match(w.s.sqls[0], /insert into public\."productos"/);
    assert.match(w.s.logs[0], / auto_repair=0 db=2 accounts=0 roles=0 rows=0$/);
    assert.ok(w.s.calls[0].tools.some((t) => t.name === 'db_change'));
  } finally { w.close(); }
});

test('el modelo recibe el esquema actual con el modo de cada tabla y las reglas; la llave de servicio no aparece en nada', async () => {
  const schema = [{ name: 'pedidos', access: 'inbox', columns: [{ name: 'cliente', type: 'text', required: true }] }];
  const w = await start({ schema, replies: [turn(cannot('luego'))] });
  try {
    await w.send();
    const t = sysText(w.s.calls[0]);
    assert.match(t, /pedidos \[inbox\]: cliente text required/);
    assert.match(t, /window\.wyrdDb already exists/);
    assert.match(t, /db_change tool ONCE/);
    assert.doesNotMatch(t, /service_role|SERVICE_ROLE|eyJ|DB_CHANGE|SEARCH|NO_PUEDO|SUMMARY/);
    assert.match(systemPrompt(false, { dbOn: false }), /a database, any Google service/);
    assert.doesNotMatch(systemPrompt(false, { dbOn: true }), /a database, any Google service/);
    assert.match(systemPrompt(true, { dbOn: true }), /reading the owner's Gmail/);
  } finally { w.close(); }
});

test('sin base activa: el modelo sabe que no hay base, y si llama db_change igual se contesta NO_BASE_MESSAGE sin tocar nada', async () => {
  const w = await start({ ready: false, replies: [turn(rep('index.html', LI, '<li>x</li>'), dbc(CREATE), fin('x'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(r.body.summary, NO_BASE_MESSAGE);
    assert.deepEqual(r.body.changed, []);
    assert.equal(w.s.runs, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.match(sysText(w.s.calls[0]), /has NO database yet/);
    assert.ok(systemPrompt(false, { dbOn: true, dbReady: false }).includes(NO_BASE_MESSAGE));
  } finally { w.close(); }
});

test('db_change inválido: nada se toca; el error vuelve al modelo en el mismo ciclo y lo corrige', async () => {
  const bad = { create_tables: [{ name: 'Mal Nombre', access: 'catalog', columns: [{ name: 'a', type: 'text' }] }] };
  const w = await start({ replies: [turn(dbc(bad)), turn(rep('index.html', LI, '<li data-db>x</li>'), dbc(CREATE), fin('ok'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(JSON.stringify(w.s.calls[1].messages), /not valid: use lowercase/);
    assert.equal(w.s.runs, 1);
    assert.match(w.s.files.get('index.html'), /data-db/);
  } finally { w.close(); }
});

test('db_change se ejecuta SOLO al final: una segunda llamada se rechaza y finish con cambios sin base no corre nada antes', async () => {
  const w = await start({ replies: [turn(dbc(CREATE)), turn(dbc(CREATE)), turn(fin('listo'))] });
  try {
    assert.equal((await w.send()).status, 200);
    assert.match(results(w.s.calls[2]), /only ONE call per task/);
    assert.equal(w.s.runs, 1);
  } finally { w.close(); }
  const early = await start({ replies: [turn(dbc(CREATE)), turn(cannot('mejor no'))] });
  try {
    await early.send();
    assert.equal(early.s.runs, 0);   // un cannot posterior: la base nunca se tocó
  } finally { early.close(); }
});

test('si la base rechaza el cambio NO se guarda nada del sitio; el error vuelve en finish (sin llaves) y el ciclo lo reintenta', async () => {
  const first = turn(rep('index.html', LI, '<li>1</li>'), dbc(CREATE), fin('uno'));
  const w = await start({ failRun: ['relation "productos" already exists'], replies: [first, turn(fin('dos'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 200);                                    // el segundo finish lo logra
    assert.match(JSON.stringify(w.s.calls[1].messages), /database rejected the change \(nothing was saved\): relation \\"productos\\" already exists/);
    assert.equal(w.s.sqls.length, 1);
    assert.match(w.s.files.get('index.html'), /<li>1<\/li>/);
  } finally { w.close(); }
  const never = await start({ failRun: ['a', 'b'], replies: [first, turn(fin('dos')), turn()] });
  try {
    const r = await never.send();
    assert.equal(r.status, 422);
    assert.equal(never.s.files.get('index.html'), HTML);
    assert.equal(never.s.sqls.length, 0);
  } finally { never.close(); }
});

test('si los archivos fallan DESPUÉS de la base: el sitio queda como estaba y el mensaje dice que las tablas SÍ se crearon', async () => {
  const w = await start({ failFiles: true, replies: [turn(rep('index.html', LI, '<li>1</li>'), dbc(CREATE), fin('x'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 500);
    assert.match(r.body.error, /tablas de la base de datos SÍ se crearon/);
    assert.equal(w.s.sqls.length, 1);
    assert.equal(w.s.files.get('index.html'), HTML);
    assert.match(w.s.logs[0], /result=save_failed/);
  } finally { w.close(); }
});

test('un cambio solo de tablas (sin tocar archivos) vale; con solo archivos y sin db_change no se toca la base', async () => {
  const w = await start({ replies: [turn(dbc(CREATE), fin('Listo.'))] });
  try {
    const r = await w.send('solo crea la tabla');
    assert.deepEqual([r.status, r.body.changed], [200, []]);
    assert.equal(w.s.sqls.length, 1);
  } finally { w.close(); }
  const f = await start({ replies: [turn(rep('index.html', LI, '<li>9</li>'), fin('Listo.'))] });
  try {
    const r = await f.send('cambia el precio');
    assert.deepEqual([r.status, r.body.dbChanged], [200, []]);
    assert.equal(f.s.runs, 0);
  } finally { f.close(); }
});

test('cannot del modelo (borrar tabla, cuentas de usuario) pasa tal cual y no toca nada', async () => {
  const w = await start({ replies: [turn(cannot('Eso todavía se hace desde Ajustes → Base de datos.'))] });
  try {
    const r = await w.send('borra la tabla de pedidos');
    assert.equal(r.body.summary, 'Eso todavía se hace desde Ajustes → Base de datos.');
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
});

test('si la base del sitio no se puede leer, 502 claro y el modelo ni se llama', async () => {
  const w = await start({ readFails: true, replies: [turn(fin('x'))] });
  try {
    const r = await w.send();
    assert.equal(r.status, 502);
    assert.equal(r.body.code, 'DB_UNREADABLE');
    assert.equal(w.s.calls.length, 0);
  } finally { w.close(); }
});

test('una petición que viola reglas del brief (borrar, cambiar acceso) se rechaza al momento y antes de tocar la base', async () => {
  const w = await start({ replies: [turn(dbc({ drop_tables: ['productos'] })), turn(cannot('no'))] });
  try {
    await w.send('borra productos');
    assert.match(results(w.s.calls[1]), /drop_tables.{1,3} is not allowed/);
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
});

test('la lista de cannot lleva todo lo que el editor no hace, una sola vez', () => {
  const p = systemPrompt(false, { dbOn: true, dbReady: true, aiOn: false });
  for (const frag of ['did not attach', 'Conecta tu Google en Ajustes → Conectores y vuelve a pedírmelo.', 'Configura a qué correo llegan los mensajes en Ajustes → Correo.', 'Eso todavía no está disponible para sitios.', 'Eso todavía se hace desde Ajustes → Base de datos.', 'Recuperar la contraseña y confirmar el correo todavía no están disponibles en este sitio.', 'Los administradores se asignan en Ajustes → Base de datos → Usuarios.', 'La IA para sitios no está activada todavía.']) {
    assert.equal(p.split(frag).length - 1, 1, frag);
  }
});

// ============================ D3: cuentas en el retoque ============================
const AUTH = rep('index.html', '<ul id="lista">', '<ul id="lista"><button id="entrar" onclick="wyrdDb.auth.signInWithPassword({email:\'a\',password:\'b\'})">Entrar</button>');
const USER_TABLE = { accounts: true, create_tables: [{ name: 'pedidos', access: 'user', columns: [{ name: 'total', type: 'integer' }] }] };

test('D3: con cuentas apagadas, «accounts»: true las enciende ANTES de tocar la base y de guardar los archivos (orden cuentas → base → archivos)', async () => {
  const w = await start({ replies: [turn(AUTH, dbc(USER_TABLE), fin('Listo.'))] });
  try {
    const r = await w.send('agrega registro y que cada cliente vea sus pedidos');
    assert.equal(r.status, 200);
    assert.deepEqual(w.s.order, ['accounts', 'db', 'files']);
    assert.equal(r.body.accountsEnabled, true);
    assert.deepEqual(r.body.dbChanged, [{ table: 'pedidos', action: 'created' }]);
    assert.match(w.s.sqls[0], /create policy wyrd_user_select/);
    assert.match(w.s.logs[0], / db=1 accounts=1 roles=0 rows=0$/);
    assert.match(sysText(w.s.calls[0]), /Accounts are currently OFF/);
  } finally { w.close(); }
});

test('D3: código que usa wyrdDb.auth SIN cuentas ni «accounts» se rechaza en finish antes de tocar nada; con db_change accounts sí pasa', async () => {
  const w = await start({ replies: [turn(AUTH, fin('x')), turn(dbc({ accounts: true }), fin('y'))] });
  try {
    const r = await w.send('agrega entrar');
    assert.equal(r.status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(JSON.stringify(w.s.calls[1].messages), /uses wyrdDb\.auth but accounts are OFF/);
    assert.deepEqual(w.s.order, ['accounts', 'files']);          // un cambio de solo cuentas: sin base
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
  const nope = await start({ replies: [turn(AUTH, fin('x')), turn(fin('y')), turn()] });
  try {
    assert.equal((await nope.send('agrega entrar')).status, 422);
    assert.deepEqual(nope.s.order, []);
    assert.equal(nope.s.enables, 0);
    assert.equal(nope.s.files.get('index.html'), HTML);
  } finally { nope.close(); }
});

test('D3: con cuentas YA encendidas no se vuelven a encender, y el código con wyrdDb.auth pasa solo', async () => {
  const w = await start({ accounts: true, replies: [turn(AUTH, dbc(USER_TABLE), fin('Listo.'))] });
  try {
    const r = await w.send('agrega que cada cliente vea sus pedidos');
    assert.equal(r.status, 200);
    assert.equal(w.s.enables, 0);
    assert.equal(r.body.accountsEnabled, undefined);
    assert.match(sysText(w.s.calls[0]), /Accounts are currently ON/);
    assert.match(w.s.logs[0], / accounts=1 roles=0 rows=0$/);
  } finally { w.close(); }
  const plain = await start({ accounts: true, replies: [turn(rep('index.html', LI, '<li>1</li>'), fin('ok'))] });
  try { assert.equal((await plain.send('cambia')).status, 200); } finally { plain.close(); }
});

test('D3: si Supabase no deja encender las cuentas NO se toca la base ni los archivos; el error vuelve en finish', async () => {
  const w = await start({ failEnable: true, replies: [turn(AUTH, dbc(USER_TABLE), fin('a')), turn(fin('b')), turn()] });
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
    const w = await start({ replies: [turn(dbc(change)), turn(fin('x'))] });
    try {
      await w.send('x');
      assert.match(results(w.s.calls[1]), /db_change rejected/);   // no se aceptó: finish corre sin base
      assert.equal(w.s.enables + w.s.runs, 0);
    } finally { w.close(); }
  }
});

test('D3: si los archivos fallan tras las cuentas (sin tablas) el mensaje dice que las cuentas SÍ se encendieron', async () => {
  const w = await start({ failFiles: true, replies: [turn(AUTH, dbc({ accounts: true }), fin('x'))] });
  try {
    const r = await w.send('agrega entrar');
    assert.equal(r.status, 500);
    assert.match(r.body.error, /las cuentas SÍ se encendieron/);
    assert.equal(w.s.accounts, true);
  } finally { w.close(); }
});

test('D3: el modelo recibe el aviso fijo de la vista previa y, en el prompt, las dos frases de cannot (roles; Google y correo)', async () => {
  const w = await start({ replies: [turn(cannot('x'))] });
  try {
    await w.send('x');
    assert.match(sysText(w.s.calls[0]), /En la vista previa la sesión no se conserva al recargar; en el sitio publicado sí\./);
    assert.match(w.s.calls[0].system[0].text, /Los administradores se asignan en Ajustes → Base de datos → Usuarios./);
    assert.match(w.s.calls[0].system[0].text, /Recuperar la contraseña y confirmar el correo todavía no están disponibles en este sitio\./);
  } finally { w.close(); }
});

// ============================ D4: administradores en el retoque ============================
const ISADMIN = rep('index.html', '<ul id="lista">', '<ul id="lista"><script>window.wyrdAuth.isAdmin().then(function (a) { if (!a) document.title = "No tienes acceso"; });</script>');
const PEDIDOS_ADMIN = { accounts: true, roles: true, create_tables: [{ name: 'pedidos', access: 'user', admin_access: 'read', columns: [{ name: 'total', type: 'integer' }] }] };

test('D4: código con wyrdAuth.isAdmin SIN roles se rechaza en finish; con «roles»: true en db_change pasa, enciende roles y el registro dice roles=1', async () => {
  const w = await start({ accounts: true, replies: [turn(ISADMIN, fin('x')), turn(dbc({ roles: true, accounts: true }), fin('Listo.'))] });
  try {
    const r = await w.send('haz un panel de administración');
    assert.equal(r.status, 200);
    assert.equal(w.s.calls.length, 2);
    assert.match(JSON.stringify(w.s.calls[1].messages), /uses wyrdAuth\.isAdmin but administrator roles are OFF/);
    assert.match(w.s.sqls[0], /create table if not exists public\.wyrd_roles/);
    assert.match(w.s.logs[0], / accounts=1 roles=1 rows=0$/);
  } finally { w.close(); }
  const nope = await start({ accounts: true, replies: [turn(ISADMIN, fin('x')), turn(fin('y')), turn()] });
  try {
    assert.equal((await nope.send('haz un panel')).status, 422);
    assert.equal(nope.s.sqls.length, 0);
    assert.equal(nope.s.files.get('index.html'), HTML);
  } finally { nope.close(); }
});

test('D4: db_change con admin_access y roles crea la tabla con las reglas de administrador, antes de los archivos', async () => {
  const w = await start({ accounts: true, replies: [turn(dbc(PEDIDOS_ADMIN), ISADMIN, fin('Listo.'))] });
  try {
    const r = await w.send('panel de pedidos');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.dbChanged, [{ table: 'pedidos', action: 'created' }]);
    assert.ok(w.s.sqls[0].indexOf('wyrd_is_admin() returns') < w.s.sqls[0].indexOf('create policy wyrd_admin_select'));
    assert.match(sysText(w.s.calls[0]), /ADMINISTRATORS\. Roles are currently OFF/);
  } finally { w.close(); }
});

test('D4: las tablas wyrd_* no existen para el modelo: insert_rows a wyrd_roles se rechaza aunque roles ya estén encendidos', async () => {
  const schema = shapeSchema([{ table_name: 'wyrd_roles', comment: null, columns: [{ name: 'user_id', type: 'uuid', required: true }] }, { table_name: 'pedidos', comment: 'wyrd:access=private', columns: [] }]);
  const w = await start({ accounts: true, schema, replies: [turn(dbc({ insert_rows: [{ table: 'wyrd_roles', rows: [{ user_id: '123e4567-e89b-42d3-a456-426614174000' }] }] }), fin('x')), turn(fin('y')), turn()] });
  try {
    assert.equal((await w.send('hazme administrador')).status, 200);   // el db_change se rechaza (error de la herramienta) y no se ejecuta nada
    assert.match(JSON.stringify(w.s.calls[0].system), /Roles are currently ON/);
    assert.doesNotMatch(sysText(w.s.calls[0]), /- wyrd_roles/);                   // ni siquiera se lista
    assert.equal(w.s.sqls.length, 0);
  } finally { w.close(); }
});

// ============================ Brief G: servicios de Google en el retoque ============================
const GSTATE = { googleOn: true, googleEmail: 'dueno@gmail.com', dest: null, sheets: { forms: false, bookings: false }, folder: false };

test('G: con servicios, el modelo recibe el bloque con las direcciones absolutas del proyecto y el aviso de «probar manda correos de verdad» la primera vez', async () => {
  const w = await start({ services: { state: async () => GSTATE, appUrl: () => 'https://wyrd.test/' }, replies: [turn(fin('Listo.'))] });
  try {
    assert.equal((await w.send('agrega un formulario')).status, 200);
    const t = sysText(w.s.calls[0]);
    assert.match(t, /SITE SERVICES/);
    assert.match(t, /POST https:\/\/wyrd\.test\/api\/public\/form\/p1/);
    assert.match(t, /POST https:\/\/wyrd\.test\/api\/public\/site\/p1\/booking/);
    assert.match(t, /Google is CONNECTED/);
    assert.match(t, /Ojo: probarlo aquí manda correos de verdad\./);
    assert.doesNotMatch(t, /ya29|refresh|access_token|service_role/i);
    assert.doesNotMatch(w.s.calls[0].system[0].text, /Conecta tu Google en Ajustes → Conectores y vuelve a pedírmelo\./);   // conectado: no se niega la agenda
  } finally { w.close(); }
});

test('G: sin Google conectado el modelo recibe las negativas con la frase exacta y sin contratos de agenda ni archivos', async () => {
  const w = await start({ services: { state: async () => ({ googleOn: false, dest: null }), appUrl: () => 'https://wyrd.test' }, replies: [turn(fin('x'))] });
  try {
    await w.send('agrega una agenda');
    const t = sysText(w.s.calls[0]);
    assert.match(t, /Google is NOT connected/);
    assert.doesNotMatch(t, /\/booking|\/upload|\/availability/);
    assert.match(w.s.calls[0].system[0].text, /Conecta tu Google en Ajustes → Conectores y vuelve a pedírmelo\./);
    assert.match(w.s.calls[0].system[0].text, /Configura a qué correo llegan los mensajes en Ajustes → Correo\./);
  } finally { w.close(); }
});

test('G: si el estado de Google no se puede leer, el retoque no se inventa uno: 502 y nada se guarda', async () => {
  const w = await start({ services: { state: async () => { throw new Error('crm caído'); }, appUrl: () => 'x' }, replies: [turn(fin('x'))] });
  try {
    const r = await w.send('agrega un formulario');
    assert.equal(r.status, 502);
    assert.equal(w.s.calls.length, 0);
    assert.equal(w.s.files.get('index.html'), HTML);
  } finally { w.close(); }
});

test('G: si el sitio ya llama un servicio, no repite el aviso de correos de verdad', async () => {
  const w = await start({ services: { state: async () => GSTATE, appUrl: () => 'https://wyrd.test' }, replies: [turn(fin('x'))] });
  w.s.files.set('index.html', HTML.replace('<ul', "<script>fetch('https://wyrd.test/api/public/form/p1')</script><ul"));
  try {
    await w.send('cambia el texto');
    assert.doesNotMatch(sysText(w.s.calls[0]), /FIRST time/);
  } finally { w.close(); }
});

// B8c (2026-11-26): security_fix — arreglos fijos sólo sobre lo que Seguridad marca AHORA.
const SEC_FINDINGS = [
  { severity: 'grave', kind: 'public_pii_read', table: 'prueba_b8c', policy: 'wyrd_public_read', columns: ['telefono'] },
  { severity: 'grave', kind: 'public_write', table: 'prueba_b8c', policy: 'prueba_b8c_abierta', cmd: 'UPDATE' },
];
const secFix = (fixes) => call('security_fix', { fixes, doing: 'Quitando permisos abiertos' });

test('B8c: security_fix quita los permisos señalados junto con los demás cambios de base y lo dice en dbChanged', async () => {
  const w = await start({ findings: SEC_FINDINGS, replies: [turn(secFix([
    { action: 'remove_permission', table: 'prueba_b8c', policy: 'wyrd_public_read' },
    { action: 'remove_permission', table: 'prueba_b8c', policy: 'prueba_b8c_abierta' },
  ]), fin('Quité los dos permisos abiertos de prueba_b8c.'))] });
  try {
    const r = await w.send('Arregla estos problemas de seguridad del sitio');
    assert.equal(r.status, 200);
    assert.ok(w.s.calls[0].tools.some((t) => t.name === 'security_fix'));
    assert.equal(w.s.sqls.length, 1);
    assert.match(w.s.sqls[0], /drop policy if exists "wyrd_public_read" on public\."prueba_b8c";/);
    assert.match(w.s.sqls[0], /drop policy if exists "prueba_b8c_abierta" on public\."prueba_b8c";/);
    assert.match(w.s.sqls[0], /wyrd:access=private/);
    assert.deepEqual(r.body.dbChanged.map((d) => d.action), ['permission_removed', 'permission_removed']);
  } finally { w.close(); }
});

test('B8c: un permiso que Seguridad no marca (o está ignorado) se rechaza y no se toca la base', async () => {
  const w = await start({ findings: SEC_FINDINGS, replies: [
    turn(secFix([{ action: 'remove_permission', table: 'prueba_equipo', policy: 'wyrd_public_read' }])),
    turn(cannot('Ese permiso está marcado a propósito.')),
  ] });
  try {
    await w.send('quita el permiso de lectura de prueba_equipo');
    assert.match(results(w.s.calls[1]), /security_fix rejected, nothing was saved/);
    assert.equal(w.s.runs, 0);
  } finally { w.close(); }
});

test('B8c: sin la lectura de hallazgos (o sin base lista) no hay security_fix', async () => {
  const w = await start({ replies: [turn(cannot('no'))] });
  try {
    await w.send();
    assert.ok(!w.s.calls[0].tools.some((t) => t.name === 'security_fix'));
  } finally { w.close(); }
  const w2 = await start({ ready: false, findings: SEC_FINDINGS, replies: [turn(cannot('no'))] });
  try {
    await w2.send();
    assert.ok(!w2.s.calls[0].tools.some((t) => t.name === 'security_fix'));
  } finally { w2.close(); }
});
