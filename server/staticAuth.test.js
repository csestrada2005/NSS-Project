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
    if (m) { const f = s.users.find((x) => x.id === m[1]); return f ? json(200, f) : json(404, {}); }
    return json(404, {});
  };
  return { s, fetchImpl };
}

test('encender cuentas: manda SOLO los tres campos de la referencia oficial, lee de vuelta y es idempotente', async () => {
  const f = fakeSupabase();
  const state = await enableAccounts(REF, TOKEN, f.fetchImpl);
  assert.deepEqual(state, { enabled: true, signupOpen: true });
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

test('el estado: «cuentas» = autoconfirmar y contraseña mínima de 8; el registro público es aparte', () => {
  assert.deepEqual(accountsFrom({ mailer_autoconfirm: true, password_min_length: 8, disable_signup: false }), { enabled: true, signupOpen: true });
  assert.deepEqual(accountsFrom({ mailer_autoconfirm: true, password_min_length: 10, disable_signup: true }), { enabled: true, signupOpen: false });
  assert.equal(accountsFrom({ mailer_autoconfirm: false, password_min_length: 8 }).enabled, false);
  assert.equal(accountsFrom({ mailer_autoconfirm: true, password_min_length: 6 }).enabled, false);
  assert.equal(accountsFrom({}).enabled, false);
});

test('lista de usuarios: solo correo y fechas, 50 por página, el total sale del encabezado y la llave va en la cabecera pero no en la respuesta', async () => {
  const users = Array.from({ length: 120 }, (_, i) => ({ id: `u${i}`, email: `u${i}@x.test`, created_at: '2026-11-01', last_sign_in_at: null, encrypted_password: 'hash', phone: '55' }));
  const f = fakeSupabase({ users });
  const p1 = await listUsers(URL_DB, SERVICE, { page: 1, perPage: 50 }, f.fetchImpl);
  assert.equal(p1.users.length, 50);
  assert.equal(p1.total, 120);
  assert.deepEqual(Object.keys(p1.users[0]).sort(), ['created_at', 'email', 'last_sign_in_at']);   // nada de id, hash ni teléfono
  assert.equal((await listUsers(URL_DB, SERVICE, { page: 3, perPage: 50 }, f.fetchImpl)).users.length, 20);
  assert.ok(!JSON.stringify(p1).includes(SERVICE));
  assert.equal(f.s.calls[0].apikey, SERVICE);
});

test('correos por id', async () => {
  const f = fakeSupabase({ users: [{ id: ID1, email: 'a@x.test' }, { id: ID2, email: 'b@x.test' }] });
  assert.deepEqual(await emailsFor(URL_DB, SERVICE, [ID1, ID2, '323e4567-e89b-12d3-a456-426614174000'], f.fetchImpl), { [ID1]: 'a@x.test', [ID2]: 'b@x.test' });
});

// ---- el endpoint ----
async function start({ kind = 'static', owner = 'u1', hasDb = true, token = TOKEN, ...fake } = {}) {
  const f = fakeSupabase(fake);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  registerStaticAuth(app, {
    repo: () => ({ getProject: async (id) => (id === 'p1' ? { id, user_id: owner, kind } : null) }),
    requireOwner: async (req, res, id) => { if (id !== 'p1') { res.status(404).json({ error: 'x' }); return false; } return true; },
    mgmtToken: () => token,
    target: async () => (hasDb ? { ref: REF, url: URL_DB, serviceKey: SERVICE } : null),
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
  assert.deepEqual(st.body, { enabled: true, signupOpen: true });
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
  assert.deepEqual((await w.call('GET', `${P}/status`)).body, { enabled: true, signupOpen: false });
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
