import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { ACCOUNTS_MIN_PASSWORD, accountsFrom, emailsFor, enableAccounts, listUsers, readAccountsState, registerStaticAuth } from './staticAuth.js';

// D3 (2026-11-14): el módulo de cuentas con un Auth y una API de administración FALSOS. Lo que importa: idempotente, lee de vuelta,
// la llave de servicio y el token nunca salen en una respuesta, y solo el dueño de un sitio importado con base entra.
const TOKEN = 'tok-management-secreto';
const SERVICE = 'llave-de-servicio-secreta';
const URL_DB = 'https://abcdefghijklmnopqrst.supabase.co';
const REF = 'abcdefghijklmnopqrst';
const ID1 = '123e4567-e89b-12d3-a456-426614174000';
const ID2 = '223e4567-e89b-12d3-a456-426614174000';

function fakeSupabase({ config = {}, users = [], patchStatus = 200, ignorePatch = false } = {}) {
  const s = { config: { disable_signup: true, mailer_autoconfirm: false, password_min_length: 6, site_url: 'https://otra.test', ...config }, calls: [], users };
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    const method = opts.method ?? 'GET';
    s.calls.push({ method, path: u.pathname + u.search, auth: opts.headers?.Authorization, apikey: opts.headers?.apikey, body: opts.body });
    const json = (status, body, extra = {}) => ({ ok: status < 400, status, json: async () => body, headers: { get: (k) => extra[k.toLowerCase()] ?? null } });
    if (u.host === 'api.supabase.com' && u.pathname === `/v1/projects/${REF}/config/auth`) {
      if (method === 'PATCH') {
        if (patchStatus !== 200) return json(patchStatus, {});
        if (!ignorePatch) Object.assign(s.config, JSON.parse(opts.body));
        return json(200, s.config);
      }
      return json(200, s.config);
    }
    if (u.pathname === '/auth/v1/admin/users') {
      const page = Number(u.searchParams.get('page')); const per = Number(u.searchParams.get('per_page'));
      return json(200, { users: s.users.slice((page - 1) * per, page * per), aud: 'authenticated' }, { 'x-total-count': String(s.users.length) });
    }
    const m = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(u.pathname);
    if (m) {
      const f = s.users.find((x) => x.id === m[1]);
      if (f && method === 'PUT') Object.assign(f, JSON.parse(opts.body));
      return f ? json(200, f) : json(404, {});
    }
    return json(404, {});
  };
  return { s, fetchImpl };
}

test('encender cuentas: manda SOLO los tres campos de la referencia oficial, lee de vuelta y es idempotente', async () => {
  const f = fakeSupabase();
  const state = await enableAccounts(REF, TOKEN, f.fetchImpl);
  assert.deepEqual(state, { enabled: true, signupOpen: true, confirmEmail: false });
  const patch = f.s.calls.find((c) => c.method === 'PATCH');
  assert.deepEqual(JSON.parse(patch.body), { disable_signup: false, mailer_autoconfirm: true, password_min_length: ACCOUNTS_MIN_PASSWORD });
  assert.equal(f.s.config.site_url, 'https://otra.test');                    // no pisa lo que fijó authSiteUrl
  assert.equal(f.s.calls[f.s.calls.length - 1].method, 'GET');               // la última llamada es la lectura de vuelta
  const again = await enableAccounts(REF, TOKEN, f.fetchImpl);               // dos veces: mismo resultado
  assert.deepEqual(again, state);
  assert.deepEqual({ ...f.s.config, site_url: undefined }, { disable_signup: false, mailer_autoconfirm: true, password_min_length: 8, site_url: undefined });
});

test('encender cuentas: si Supabase no acepta o no deja los valores, lanza; el token no sale en el error', async () => {
  const bad = fakeSupabase({ patchStatus: 403 });
  await assert.rejects(() => enableAccounts(REF, TOKEN, bad.fetchImpl), (e) => /PATCH config\/auth 403/.test(e.message) && !e.message.includes(TOKEN));
  const silent = fakeSupabase({ ignorePatch: true });                        // acepta pero no cambia nada: no se da por hecho
  await assert.rejects(() => enableAccounts(REF, TOKEN, silent.fetchImpl), (e) => /no quedaron encendidas/.test(e.message) && !e.message.includes(TOKEN));
});

test('el estado: «cuentas» = contraseña mínima de 8; registro y confirmación de correo son aparte (D3b)', () => {
  assert.deepEqual(accountsFrom({ mailer_autoconfirm: true, password_min_length: 8, disable_signup: false }), { enabled: true, signupOpen: true, confirmEmail: false });
  assert.deepEqual(accountsFrom({ mailer_autoconfirm: true, password_min_length: 10, disable_signup: true }), { enabled: true, signupOpen: false, confirmEmail: false });
  assert.deepEqual(accountsFrom({ mailer_autoconfirm: false, password_min_length: 8 }), { enabled: true, signupOpen: true, confirmEmail: true });   // confirmar NO apaga las cuentas
  assert.equal(accountsFrom({ mailer_autoconfirm: true, password_min_length: 6 }).enabled, false);
  assert.equal(accountsFrom({}).enabled, false);
});

test('lista de usuarios: solo correo y fechas, 50 por página, el total sale del encabezado y la llave va en la cabecera pero no en la respuesta', async () => {
  const users = Array.from({ length: 120 }, (_, i) => ({ id: `u${i}`, email: `u${i}@x.test`, created_at: '2026-11-01', last_sign_in_at: null, encrypted_password: 'hash', phone: '55' }));
  const f = fakeSupabase({ users });
  const p1 = await listUsers(URL_DB, SERVICE, { page: 1, perPage: 50 }, f.fetchImpl);
  assert.equal(p1.users.length, 50);
  assert.equal(p1.total, 120);
  assert.deepEqual(Object.keys(p1.users[0]).sort(), ['created_at', 'email', 'id', 'last_sign_in_at']);   // el id (para marcar administradores); nada de hash ni teléfono
  assert.equal((await listUsers(URL_DB, SERVICE, { page: 3, perPage: 50 }, f.fetchImpl)).users.length, 20);
  assert.ok(!JSON.stringify(p1).includes(SERVICE));
  assert.equal(f.s.calls[0].apikey, SERVICE);
});

test('correos por id', async () => {
  const f = fakeSupabase({ users: [{ id: ID1, email: 'a@x.test' }, { id: ID2, email: 'b@x.test' }] });
  assert.deepEqual(await emailsFor(URL_DB, SERVICE, [ID1, ID2, '323e4567-e89b-12d3-a456-426614174000'], f.fetchImpl), { [ID1]: 'a@x.test', [ID2]: 'b@x.test' });
});

// ---- el endpoint ----
async function start({ kind = 'static', owner = 'u1', hasDb = true, token = TOKEN, email, google, roles, ...fake } = {}) {
  const f = fakeSupabase(fake);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  registerStaticAuth(app, {
    repo: () => ({ getProject: async (id) => (id === 'p1' ? { id, user_id: owner, kind } : null) }),
    requireOwner: async (req, res, id) => { if (id !== 'p1') { res.status(404).json({ error: 'x' }); return false; } return true; },
    mgmtToken: () => token,
    target: async () => (hasDb ? { ref: REF, url: URL_DB, serviceKey: SERVICE } : null),
    ...(email ? { email } : {}),
    ...(google ? { google } : {}),
    ...(roles ? { sql: roles.sql } : {}),
    fetchImpl: f.fetchImpl,
  });
  const server = http.createServer(app).listen(0);
  const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const rq = http.request({ port: server.address().port, method, path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, text: d, body: d ? JSON.parse(d) : null }));
    });
    rq.on('error', reject); rq.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return { ...f, call, close: () => server.close() };
}
const P = '/api/projects/p1/static-auth';

test('endpoints: estado, lista paginada y correos; NINGUNA respuesta lleva la llave de servicio ni el token', async () => {
  const w = await start({ config: { mailer_autoconfirm: true, password_min_length: 8, disable_signup: false }, users: Array.from({ length: 60 }, (_, i) => ({ id: i === 0 ? ID1 : `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, email: `u${i}@x.test`, created_at: '2026-11-01', last_sign_in_at: null })) });
  const st = await w.call('GET', `${P}/status`);
  assert.deepEqual(st.body, { enabled: true, signupOpen: true, confirmEmail: false, email: { available: false, active: false, sender: null } });
  const list = await w.call('GET', `${P}/users?page=2`);
  assert.deepEqual([list.body.users.length, list.body.total, list.body.page, list.body.perPage], [10, 60, 2, 50]);
  const em = await w.call('POST', `${P}/emails`, { ids: [ID1] });
  assert.deepEqual(em.body, { emails: { [ID1]: 'u0@x.test' } });
  for (const r of [st, list, em]) { assert.ok(!r.text.includes(SERVICE)); assert.ok(!r.text.includes(TOKEN)); }
  w.close();
});

test('endpoints: el registro público se apaga y se enciende (leyendo de vuelta); no toca autoconfirmar', async () => {
  const w = await start({ config: { mailer_autoconfirm: true, password_min_length: 8, disable_signup: false } });
  assert.deepEqual((await w.call('PUT', `${P}/signup`, { open: false })).body, { signupOpen: false });
  assert.equal(w.s.config.disable_signup, true);
  assert.equal(w.s.config.mailer_autoconfirm, true);
  assert.deepEqual((await w.call('GET', `${P}/status`)).body.signupOpen, false);
  assert.deepEqual((await w.call('PUT', `${P}/signup`, { open: true })).body, { signupOpen: true });
  assert.equal((await w.call('PUT', `${P}/signup`, { open: 'si' })).status, 400);
  const patches = w.s.calls.filter((c) => c.method === 'PATCH');
  assert.ok(patches.every((c) => Object.keys(JSON.parse(c.body)).join() === 'disable_signup'));   // un solo campo por cambio
  w.close();
});

test('endpoints: dueño ajeno, proyecto generado y sitio sin base se rechazan sin llamar a Supabase; ids inválidos también', async () => {
  const w = await start();
  w.s.calls.length = 0;
  const bad = await start({ owner: 'otro' });
  assert.equal((await bad.call('GET', `${P}/users`)).status, 404);
  assert.equal(bad.s.calls.length, 0);
  bad.close();
  const g = await start({ kind: 'generated' });
  assert.equal((await g.call('GET', `${P}/status`)).status, 409);
  assert.equal(g.s.calls.length, 0);
  g.close();
  const n = await start({ hasDb: false });
  assert.equal((await n.call('GET', `${P}/status`)).body.code, 'NO_DB');
  assert.equal(n.s.calls.length, 0);
  n.close();
  assert.equal((await w.call('POST', `${P}/emails`, { ids: ['no-uuid'] })).status, 400);
  assert.equal((await w.call('POST', `${P}/emails`, { ids: Array.from({ length: 51 }, () => ID1).map((x, i) => `${i.toString(16).padStart(8, '0')}-e89b-12d3-a456-426614174000`) })).status, 400);
  assert.equal(w.s.calls.length, 0);
  const noTok = await start({ token: '' });
  assert.equal((await noTok.call('GET', `${P}/status`)).status, 503);
  noTok.close();
  w.close();
});

// ---- D3b: correo y confirmación ----
const mail = (active = true) => ({ available: () => true, status: async () => ({ active, sender: active ? 'noreply@nebustudio.com' : null }), setup: async () => {} });

test('D3b: confirmar el correo NO apaga las cuentas, y el estado muestra el correo', async () => {
  const w = await start({ config: { mailer_autoconfirm: false, password_min_length: 8, disable_signup: false }, email: mail(true) });
  assert.deepEqual((await w.call('GET', `${P}/status`)).body, { enabled: true, signupOpen: true, confirmEmail: true, email: { available: true, active: true, sender: 'noreply@nebustudio.com' } });
  w.close();
});

test('D3b: el interruptor de confirmación exige el correo activo, escribe SOLO autoconfirmar y lee de vuelta', async () => {
  const off = await start({ config: { mailer_autoconfirm: true, password_min_length: 8 }, email: mail(false) });
  assert.equal((await off.call('PUT', `${P}/confirmation`, { on: true })).status, 409);
  assert.equal(off.s.config.mailer_autoconfirm, true);                        // no se tocó
  off.close();
  const w = await start({ config: { mailer_autoconfirm: true, password_min_length: 8 }, email: mail(true) });
  assert.deepEqual((await w.call('PUT', `${P}/confirmation`, { on: true })).body, { confirmEmail: true });
  assert.equal(w.s.config.mailer_autoconfirm, false);
  assert.deepEqual((await w.call('PUT', `${P}/confirmation`, { on: false })).body, { confirmEmail: false });
  assert.equal((await w.call('PUT', `${P}/confirmation`, { on: 'si' })).status, 400);
  assert.ok(w.s.calls.filter((c) => c.method === 'PATCH').every((c) => Object.keys(JSON.parse(c.body)).join() === 'mailer_autoconfirm'));
  w.close();
});

test('D3b: activar el correo: sin llave de Wyrd responde apagado; con ella llama a setup del proyecto del dueño', async () => {
  const none = await start({ config: { password_min_length: 8 } });
  assert.equal((await none.call('POST', `${P}/email/setup`)).status, 503);
  none.close();
  const seen = [];
  const w = await start({ config: { password_min_length: 8 }, email: { ...mail(false), setup: async (id, ref) => { seen.push([id, ref]); } } });
  assert.deepEqual((await w.call('POST', `${P}/email/setup`)).body, { active: true });
  assert.deepEqual(seen, [['p1', REF]]);
  w.close();
  const other = await start({ owner: 'otro', email: mail(false) });
  assert.equal((await other.call('POST', `${P}/email/setup`)).status, 404);
  other.close();
});

// ---- D3c parte 1: «Usar el Google de este negocio» ----
const OWN_ID = 'abcdefghjklmnop-1234.apps.googleusercontent.com';
const OWN_SECRET = 'GOCSPX-secreto-del-negocio';
const ownDeps = () => { const d = { ended: [], forgot: [] }; d.google = { customDomain: async () => 'tienda.example.com', origins: async () => ['https://tienda.example.com'], endSessions: async (_p, id) => { d.ended.push(id); }, forget: (id) => { d.forgot.push(id); } }; return d; };
const emailUser = (id, meta = {}) => ({ id, email: `${id.slice(0, 4)}@x.test`, app_metadata: { providers: ['email'], ...meta } });

test('Google propio: formas inválidas se rechazan sin tocar a Supabase; el secreto nunca vuelve ni se registra', async () => {
  const d = ownDeps();
  const w = await start({ ...d, config: { mailer_autoconfirm: false, password_min_length: 8 } });
  for (const body of [{}, { clientId: 'x.apps.googleusercontent.com', clientSecret: 'corto' }, { clientId: 'sin-sufijo', clientSecret: OWN_SECRET }, { clientId: OWN_ID, clientSecret: 'con espacio aqui' }, { clientId: OWN_ID, clientSecret: 'x'.repeat(201) }]) {
    assert.equal((await w.call('PUT', `${P}/google-own`, body)).status, 400, JSON.stringify(body));
  }
  assert.ok(!w.s.calls.some((c) => c.method === 'PATCH'));
  w.close();
});

test('Google propio: sin confirmación de correo o con usuarios sin verificar NO se enciende; «exigir nueva contraseña» los deja listos', async () => {
  const d = ownDeps();
  const uA = '123e4567-e89b-12d3-a456-426614174000'; const uB = '223e4567-e89b-12d3-a456-426614174000'; const uC = '323e4567-e89b-12d3-a456-426614174000';
  const w = await start({ ...d, users: [emailUser(uA), emailUser(uB, { wyrd_google_verified: true }), { id: uC, app_metadata: { providers: ['google'] } }], config: { mailer_autoconfirm: true, password_min_length: 8 } });
  const body = { clientId: OWN_ID, clientSecret: OWN_SECRET };
  assert.equal((await w.call('PUT', `${P}/google-own`, body)).body.code, 'NEEDS_CONFIRMATION');
  w.s.config.mailer_autoconfirm = false;
  const blocked = await w.call('PUT', `${P}/google-own`, body);
  assert.deepEqual([blocked.status, blocked.body.code, blocked.body.count], [409, 'UNVERIFIED_USERS', 1]);   // solo uA: uB marcado, uC sin contraseña
  assert.ok(!w.s.calls.some((c) => c.method === 'PATCH' && c.body.includes('external_google')));
  assert.deepEqual((await w.call('POST', `${P}/google-own/require-reset`, {})).body, { count: 1 });
  assert.deepEqual(d.ended, [uA]);
  assert.equal(w.s.users[0].app_metadata.wyrd_google_verified, true);
  assert.ok(w.s.users[0].password.length >= 32);
  const ok = await w.call('PUT', `${P}/google-own`, body);
  assert.deepEqual(ok.body, { configured: true, clientIdHint: 'jklmnop-1234' });
  assert.deepEqual(d.forgot, ['p1']);
  assert.deepEqual([w.s.config.external_google_enabled, w.s.config.external_google_client_id], [true, OWN_ID]);
  assert.ok(!ok.text.includes(OWN_SECRET));
  w.close();
});

test('Google propio: lectura de vuelta distinta → error; el estado muestra valores para copiar y nunca el secreto; DELETE vuelve a Wyrd', async () => {
  const d = ownDeps();
  const silent = await start({ ...d, ignorePatch: true, config: { mailer_autoconfirm: false, password_min_length: 8 } });
  const bad = await silent.call('PUT', `${P}/google-own`, { clientId: OWN_ID, clientSecret: OWN_SECRET });
  assert.equal(bad.status, 502); assert.ok(!bad.text.includes(OWN_SECRET));
  silent.close();
  const w = await start({ ...d, config: { mailer_autoconfirm: false, password_min_length: 8, external_google_enabled: true, external_google_client_id: OWN_ID, external_google_secret: OWN_SECRET } });
  const st = await w.call('GET', `${P}/google-own`);
  assert.deepEqual(st.body, { configured: true, clientIdHint: 'jklmnop-1234', customDomain: 'tienda.example.com', values: { authorizedDomains: ['example.com', 'supabase.co'], jsOrigins: ['https://tienda.example.com'], redirectUri: `${URL_DB}/auth/v1/callback` }, conditions: { confirmEmail: true, unverified: 0 } });
  assert.ok(!st.text.includes(OWN_SECRET));
  assert.deepEqual((await w.call('DELETE', `${P}/google-own`)).body, { configured: false });
  assert.equal(w.s.config.external_google_enabled, false);
  assert.deepEqual(d.forgot, ['p1']);
  assert.equal((await w.call('GET', `${P}/google-own`, undefined, { 'x-user': 'otro' })).status, 404);
  w.close();
});

// ---- D4: administradores (solo el dueño; la lista trae el id y la marca; el SQL lo arma el servidor)
const fakeRoles = ({ on = true } = {}) => {
  const state = { on, admins: new Set(), sqls: [] };
  return { state, sql: async (_p, q) => {
    state.sqls.push(q);
    if (/select user_id::text as id from public\.wyrd_roles/.test(q)) { if (!state.on) throw new Error('relation "public.wyrd_roles" does not exist'); return [...state.admins].map((id) => ({ id })); }
    const one = /select 1 as ok from public\.wyrd_roles where user_id = '([^']+)'/.exec(q);
    if (one) { if (!state.on) throw new Error('relation "public.wyrd_roles" does not exist'); return state.admins.has(one[1]) ? [{ ok: 1 }] : []; }
    state.on = true;
    for (const m of q.matchAll(/insert into public\.wyrd_roles \(user_id, role\) values \('([^']+)', 'admin'\)/g)) state.admins.add(m[1]);
    for (const m of q.matchAll(/delete from public\.wyrd_roles where user_id = '([^']+)'/g)) state.admins.delete(m[1]);
    return [];
  } };
};

test('D4: el dueño marca y quita administradores; la lista muestra la marca; el primer administrador enciende los roles', async () => {
  const roles = fakeRoles({ on: false });
  const w = await start({ roles, users: [{ id: ID1, email: 'a@x.test' }, { id: ID2, email: 'b@x.test' }] });
  const before = await w.call('GET', `${P}/users`);
  assert.equal(before.body.rolesOn, false);
  assert.deepEqual(before.body.users.map((u) => u.admin), [false, false]);
  assert.deepEqual((await w.call('PUT', `${P}/users/${ID1}/admin`, { on: true })).body, { admin: true });
  assert.match(roles.state.sqls.at(-1), /create table if not exists public\.wyrd_roles/);              // roles se encienden con el primero
  assert.deepEqual((await w.call('GET', `${P}/users`)).body.users.map((u) => u.admin), [true, false]);
  assert.equal((await w.call('GET', `${P}/users`)).body.rolesOn, true);
  assert.deepEqual((await w.call('PUT', `${P}/users/${ID1}/admin`, { on: false })).body, { admin: false });
  assert.deepEqual((await w.call('GET', `${P}/users`)).body.users.map((u) => u.admin), [false, false]);
  for (const q of roles.state.sqls) assert.ok(!q.includes(SERVICE));
  w.close();
});

test('D4: solo el dueño del proyecto marca administradores; id inválido, usuario inexistente o cuerpo roto no tocan la base', async () => {
  const roles = fakeRoles();
  const other = await start({ roles, owner: 'otro', users: [{ id: ID1, email: 'a@x.test' }] });
  assert.equal((await other.call('PUT', `${P}/users/${ID1}/admin`, { on: true })).status, 404);
  other.close();
  const w = await start({ roles, users: [{ id: ID1, email: 'a@x.test' }] });
  assert.equal((await w.call('PUT', `${P}/users/no-es-uuid/admin`, { on: true })).status, 400);
  assert.equal((await w.call('PUT', `${P}/users/${ID1}/admin`, { on: 'si' })).status, 400);
  assert.equal((await w.call('PUT', `${P}/users/${ID2}/admin`, { on: true })).status, 404);
  assert.equal((await w.call('PUT', `${P}/users/${ID1}/admin`, { on: true }, { 'x-user': 'visitante' })).status, 404);   // sin ser el dueño del proyecto
  assert.deepEqual(roles.state.sqls, []);
  w.close();
});

test('D4: el dueño le pone contraseña a un ADMINISTRADOR; a un usuario normal no; largo 8-72; la contraseña no sale en ninguna respuesta', async () => {
  const roles = fakeRoles();
  roles.state.admins.add(ID1);
  const w = await start({ roles, users: [{ id: ID1, email: 'a@x.test' }, { id: ID2, email: 'b@x.test' }] });
  const PW = 'una-clave-larga-1';
  const ok = await w.call('PUT', `${P}/users/${ID1}/password`, { password: PW });
  assert.deepEqual([ok.status, ok.body], [200, { ok: true }]);
  assert.equal(w.s.users.find((u) => u.id === ID1).password, PW);               // llegó a Supabase
  assert.ok(!ok.text.includes(PW));
  const normal = await w.call('PUT', `${P}/users/${ID2}/password`, { password: PW });
  assert.deepEqual([normal.status, normal.body.code], [403, 'NOT_ADMIN']);
  assert.equal(w.s.users.find((u) => u.id === ID2).password, undefined);        // el usuario normal no se tocó
  for (const bad of ['corta', 'x'.repeat(73), 12345678, null, undefined]) assert.equal((await w.call('PUT', `${P}/users/${ID1}/password`, { password: bad })).body.code, 'BAD_PASSWORD');
  assert.equal((await w.call('PUT', `${P}/users/no-uuid/password`, { password: PW })).status, 400);
  assert.equal((await w.call('PUT', `${P}/users/${ID1}/password`, { password: PW }, { 'x-user': 'visitante' })).status, 404);   // no es el dueño del proyecto
  w.close();
  const off = await start({ roles: fakeRoles({ on: false }), users: [{ id: ID1, email: 'a@x.test' }] });                         // sin roles encendidos: nadie es administrador
  assert.equal((await off.call('PUT', `${P}/users/${ID1}/password`, { password: PW })).status, 403);
  off.close();
});

test('B-2: administrador por correo (MCP): encuentra la cuenta sin devolver la lista; correo desconocido o inválido no toca la base', async () => {
  const roles = fakeRoles();
  const users = Array.from({ length: 60 }, (_, i) => ({ id: `${String(i).padStart(8, '0')}-e89b-12d3-a456-426614174000`, email: `u${i}@x.test` }));
  const w = await start({ roles, users });
  const r = await w.call('POST', `${P}/admin-by-email`, { email: 'U55@x.test', on: true });   // en la 2.ª página, sin distinguir mayúsculas
  assert.deepEqual(r.body, { admin: true });
  assert.ok(roles.state.admins.has(users[55].id));
  const runs = roles.state.sqls.length;
  assert.equal((await w.call('POST', `${P}/admin-by-email`, { email: 'nadie@x.test', on: true })).body.code, 'NO_USER');
  assert.equal((await w.call('POST', `${P}/admin-by-email`, { email: 'no-es-correo', on: true })).status, 400);
  assert.equal((await w.call('POST', `${P}/admin-by-email`, { email: 'u1@x.test', on: true }, { 'x-user': 'visitante' })).status, 404);
  assert.equal(roles.state.sqls.length, runs);
  assert.deepEqual((await w.call('POST', `${P}/admin-by-email`, { email: 'u55@x.test', on: false })).body, { admin: false });
  assert.ok(!roles.state.admins.has(users[55].id));
  w.close();
});
