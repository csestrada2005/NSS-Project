import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import { forgetMode, STATE_TTL_MS, exactOrigin, passFor, registerStaticGoogle, safeRet, signState, verifyIdToken, verifyState } from './staticGoogle.js';

const SECRET = 'secreto-del-cliente-de-google';
const CLIENT = 'cliente.apps.googleusercontent.com';
const PID = '123e4567-e89b-12d3-a456-426614174000';
const ORIGIN = 'https://tienda.example.com';
const SERVICE = 'llave-de-servicio-del-sitio';
const SITE_URL = 'https://abcdefghijklmnopqrst.supabase.co';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };

function idToken(claims = {}, { kid = 'k1', key = privateKey } = {}) {
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url');
  const c = Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 600, email: 'Ana@Correo.test', email_verified: true, ...claims })).toString('base64url');
  return `${h}.${c}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${c}`), key).toString('base64url')}`;
}

test('state: firma buena pasa; firma alterada, vencido o sin forma no', () => {
  const now = 1_000_000;
  const st = signState(SECRET, { projectId: PID, origin: ORIGIN }, now);
  assert.deepEqual(verifyState(SECRET, st, now + 1000), { projectId: PID, origin: ORIGIN, ret: '/' });
  assert.equal(verifyState(SECRET, st, now + STATE_TTL_MS + 1), null);                 // vencido
  assert.equal(verifyState('otro-secreto', st, now + 1000), null);                     // firma de otra clave
  const [body, sig] = st.split('.');
  const forged = Buffer.from(JSON.stringify({ p: PID, o: 'https://malo.test', n: 'x', exp: now + 5000 })).toString('base64url');
  assert.equal(verifyState(SECRET, `${forged}.${sig}`, now + 1000), null);             // cuerpo alterado
  assert.equal(verifyState(SECRET, `${body}.${sig}.x`, now), null);
  assert.equal(verifyState(SECRET, undefined, now), null);
  assert.equal(verifyState(SECRET, 'basura', now), null);
});

test('exactOrigin: solo esquema + host + puerto; con ruta o usuario no es un origin', () => {
  assert.equal(exactOrigin('https://tienda.example.com'), 'https://tienda.example.com');
  for (const bad of ['https://tienda.example.com/', 'https://tienda.example.com/x', 'https://u@tienda.example.com', 'ftp://x.test', '*', '', undefined]) assert.equal(exactOrigin(bad), null, String(bad));
});

test('id_token: bueno pasa; audiencia, emisor, vencido, correo sin verificar o firma ajena se rechazan', async () => {
  const ok = await verifyIdToken(idToken(), { clientId: CLIENT, certs: [jwk] });
  assert.deepEqual(ok, { email: 'ana@correo.test' });
  const bad = async (claims, opts) => assert.rejects(() => verifyIdToken(idToken(claims, opts), { clientId: CLIENT, certs: [jwk] }));
  await bad({ aud: 'otro-cliente' });
  await bad({ iss: 'https://evil.test' });
  await bad({ exp: Math.floor(Date.now() / 1000) - 10 });
  await bad({ email_verified: false });
  await bad({ email_verified: undefined });
  await bad({ email: undefined });
  await bad({}, { key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey });   // firmado por otra llave
  await bad({}, { kid: 'desconocida' });
});

test('pase: crea la cuenta confirmada y marcada, genera el enlace y devuelve el token_hash sin reiniciar nada; la llave va en la cabecera', async () => {
  const calls = [];
  const f = async (url, o = {}) => {
    calls.push({ url, method: o.method, body: o.body, auth: o.headers?.Authorization });
    if (url.endsWith('/auth/v1/admin/users')) return { ok: true, status: 200, json: async () => ({ id: 'u1' }) };
    return { ok: true, status: 200, json: async () => ({ hashed_token: 'hash-1', action_link: 'https://x/verify?token=abc' }) };
  };
  assert.deepEqual(await passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test' }, f), { hash: 'hash-1', reset: false });
  assert.deepEqual(JSON.parse(calls[0].body), { email: 'a@b.test', email_confirm: true, app_metadata: { wyrd_google_verified: true } });
  assert.deepEqual(JSON.parse(calls[1].body), { type: 'magiclink', email: 'a@b.test' });
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.auth === `Bearer ${SERVICE}` && !c.body.includes(SERVICE)));
});

// Cuenta que ya existe (422) y generate_link devuelve el usuario con su app_metadata.
function existingUser(appMeta, { putOk = true } = {}) {
  const calls = [];
  const f = async (url, o = {}) => {
    calls.push({ method: o.method, url: String(url), body: o.body ? JSON.parse(o.body) : null });
    if (url.endsWith('/auth/v1/admin/users')) return { ok: false, status: 422, json: async () => ({}) };
    if (o.method === 'PUT') return { ok: putOk, status: putOk ? 200 : 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ id: 'u9', app_metadata: appMeta, hashed_token: 'h' }) };
  };
  return { f, calls };
}

test('pase: cuenta existente SIN marca → contraseña aleatoria, sesiones cerradas y marca (en ese orden) antes del pase', async () => {
  const { f, calls } = existingUser({ provider: 'email' });
  const order = [];
  const r = await passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test', endSessions: async (id) => { order.push(`sesiones:${id}`); } }, f);
  assert.deepEqual(r, { hash: 'h', reset: true });
  const puts = calls.filter((c) => c.method === 'PUT');
  assert.equal(puts.length, 2);
  assert.ok(puts[0].url.endsWith('/admin/users/u9') && typeof puts[0].body.password === 'string' && puts[0].body.password.length >= 32);
  assert.deepEqual(puts[1].body, { app_metadata: { provider: 'email', wyrd_google_verified: true } });
  assert.deepEqual(order, ['sesiones:u9']);
});

test('pase: cuenta existente CON marca → intacta; si falla cerrar sesiones o poner la marca, NO hay pase', async () => {
  const marked = existingUser({ wyrd_google_verified: true });
  assert.deepEqual(await passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test', endSessions: async () => { throw new Error('no debe llamarse'); } }, marked.f), { hash: 'h', reset: false });
  assert.ok(!marked.calls.some((c) => c.method === 'PUT'));
  await assert.rejects(() => passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test', endSessions: async () => { throw new Error('sin sesiones'); } }, existingUser({}).f), /sin sesiones/);
  await assert.rejects(() => passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test', endSessions: async () => {} }, existingUser({}, { putOk: false }).f), /contraseña/);
  await assert.rejects(() => passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test' }, existingUser({}).f), /sin usuario/);   // sin cómo cerrar sesiones: no se arriesga
});

test('pase: con el registro cerrado, una cuenta nueva se deshace; una que ya existía entra', async () => {
  const { f } = existingUser({ wyrd_google_verified: true });
  assert.deepEqual(await passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test', signupOpen: false }, f), { hash: 'h', reset: false });
  const calls = [];
  const fresh = async (url, o = {}) => { calls.push(`${o.method} ${url}`); return { ok: true, status: 200, json: async () => ({ id: 'nuevo', hashed_token: 'h' }) }; };
  await assert.rejects(() => passFor({ url: SITE_URL, serviceKey: SERVICE, email: 'a@b.test', signupOpen: false }, fresh), /registro cerrado/);
  assert.ok(calls.some((c) => c.startsWith('DELETE') && c.endsWith('/admin/users/nuevo')));
  assert.ok(!calls.some((c) => c.includes('generate_link')));
});

test('ruta de vuelta: solo rutas del propio sitio; lo demás vuelve a /', () => {
  assert.equal(safeRet('/pedido?x=1'), '/pedido?x=1');
  for (const bad of ['//evil.com', 'https://evil.com', '/\\evil', '/a\nb', 'a', '', undefined, '/' + 'x'.repeat(400)]) assert.equal(safeRet(bad), '/', String(bad).slice(0, 20));
});

// ---- las rutas ----
async function start({ accounts = true, signup = true, origins = [ORIGIN], googleOk = true, tokenOk = true, claims = {}, limit, own } = {}) {
  const seen = { fetches: [], cookiesIn: [] };
  const fetchImpl = async (url, o = {}) => {
    seen.fetches.push(String(url));
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return tokenOk ? { ok: true, status: 200, json: async () => ({ id_token: idToken(claims) }) } : { ok: false, status: 400, json: async () => ({}) };
    if (String(url).endsWith('/auth/v1/admin/users')) return { ok: true, status: 200, json: async () => ({ id: 'u1' }) };
    if (String(url).endsWith('/generate_link')) return { ok: true, status: 200, json: async () => ({ hashed_token: 'pase-1' }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const app = express();
  app.use((req, _res, next) => { seen.cookiesIn.push(req.headers.cookie); next(); });
  registerStaticGoogle(app, {
    clientId: () => (googleOk ? CLIENT : undefined), clientSecret: () => SECRET, appUrl: () => 'https://wyrd.example.com',
    origins: async (id) => (id === PID ? origins : []), target: async () => ({ url: SITE_URL, serviceKey: SERVICE }),
    accountsOn: async () => accounts, ownOn: async () => (typeof own === 'function' ? own() : Boolean(own)), signupOpen: async () => signup, fetchImpl, certs: [jwk], ...(limit ? { limit } : {}),
  });
  const server = http.createServer(app).listen(0);
  const get = (path) => new Promise((resolve, reject) => {
    http.get({ port: server.address().port, path }, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: d })); }).on('error', reject);
  });
  return { get, seen, close: () => server.close() };
}
const startUrl = (origin = ORIGIN, id = PID) => `/api/public/site/${id}/google/start?origin=${encodeURIComponent(origin)}`;

test('start: origin del proyecto → redirige a Google con state firmado y redirect_uri de Wyrd', async () => {
  const w = await start();
  const r = await w.get(startUrl());
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.location);
  assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://wyrd.example.com/api/public/site-google/callback');
  assert.equal(loc.searchParams.get('scope'), 'openid email profile');
  assert.deepEqual(verifyState(SECRET, loc.searchParams.get('state')), { projectId: PID, origin: ORIGIN, ret: '/' });
  const r2 = await w.get(`${startUrl()}&ret=${encodeURIComponent('/mi/cuenta')}`);
  assert.equal(verifyState(SECRET, new URL(r2.headers.location).searchParams.get('state')).ret, '/mi/cuenta');
  assert.ok(!('set-cookie' in r.headers), 'ninguna cookie');
  w.close();
});

test('start: origin ajeno, vista previa, proyecto desconocido, cuentas apagadas o Google sin configurar → rechazado sin redirigir', async () => {
  const w = await start();
  for (const url of [startUrl('https://otro.example.com'), startUrl('https://preview.wyrd.test'), startUrl(ORIGIN, '223e4567-e89b-12d3-a456-426614174000'), startUrl(ORIGIN, 'no-es-uuid'), '/api/public/site/' + PID + '/google/start']) {
    const r = await w.get(url);
    assert.ok([400, 403].includes(r.status), `${url} → ${r.status}`);
    assert.ok(!r.headers.location);
  }
  w.close();
  const off = await start({ accounts: false });
  assert.equal((await off.get(startUrl())).status, 409);
  off.close();
  const nogoogle = await start({ googleOk: false });
  assert.equal((await nogoogle.get(startUrl())).status, 503);
  nogoogle.close();
});

test('start: límite por IP', async () => {
  const w = await start({ limit: 3 });
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await w.get(startUrl())).status);
  assert.deepEqual(codes, [302, 302, 302, 429, 429]);
  w.close();
});

test('callback: flujo bueno → redirige al origin exacto y la ruta, con el pase en el #; sin cookies; la llave del sitio no aparece', async () => {
  const w = await start();
  const state = signState(SECRET, { projectId: PID, origin: ORIGIN, ret: '/pedido' });
  const r = await w.get(`/api/public/site-google/callback?code=abc&state=${encodeURIComponent(state)}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, `${ORIGIN}/pedido#wyrd_pass=pase-1`);
  assert.ok(!r.text.includes(SERVICE) && !r.headers.location.includes(SERVICE) && !('set-cookie' in r.headers));
  assert.equal(r.headers['referrer-policy'], 'no-referrer');
  w.close();
});

test('callback: state alterado o vencido, correo sin verificar, origin que ya no es del proyecto, registro cerrado → sin pase', async () => {
  const bad = signState(SECRET, { projectId: PID, origin: ORIGIN }).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  const old = signState(SECRET, { projectId: PID, origin: ORIGIN }, Date.now() - STATE_TTL_MS - 5000);
  const good = () => signState(SECRET, { projectId: PID, origin: ORIGIN });
  const w = await start();
  for (const st of [bad, old, 'x.y']) {
    const r = await w.get(`/api/public/site-google/callback?code=abc&state=${encodeURIComponent(st)}`);
    assert.equal(r.status, 400); assert.ok(!r.text.includes('pase-1') && !r.headers.location);
  }
  assert.ok(!w.seen.fetches.some((u) => u.includes('oauth2.googleapis.com')), 'ni siquiera se canjea el código');
  w.close();
  for (const opts of [{ claims: { email_verified: false } }, { claims: { aud: 'otro' } }, { tokenOk: false }, { origins: [] }, { accounts: false }, { signup: false }]) {
    const x = await start(opts);
    const r = await x.get(`/api/public/site-google/callback?code=abc&state=${encodeURIComponent(good())}`);
    assert.ok(!String(r.headers.location).includes('pase-1'), JSON.stringify(opts));
    assert.equal(r.headers.location, `${ORIGIN}/#wyrd_error=1`, JSON.stringify(opts));
    x.close();
  }
});

test('modo: off sin cuentas o sin Google de Wyrd, wyrd por defecto, own con el Google del negocio; caché de 60 s que se borra; público con CORS y sin cookies', async () => {
  const url = (id = PID) => `/api/public/site/${id}/google/mode`;
  const off = await start({ accounts: false });
  assert.deepEqual(JSON.parse((await off.get(url())).text), { mode: 'off' });
  off.close(); forgetMode(PID);
  const nog = await start({ googleOk: false });
  assert.deepEqual(JSON.parse((await nog.get(url())).text), { mode: 'off' });
  nog.close(); forgetMode(PID);
  let own = false; let reads = 0;
  const w = await start({ own: () => { reads += 1; return own; } });
  const r = await w.get(url());
  assert.deepEqual(JSON.parse(r.text), { mode: 'wyrd' });
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.ok(!('set-cookie' in r.headers));
  own = true;
  assert.deepEqual(JSON.parse((await w.get(url())).text), { mode: 'wyrd' });   // dentro de los 60 s sale del caché
  assert.equal(reads, 1);
  forgetMode(PID);                                                              // PUT/DELETE de Google propio y el interruptor de cuentas lo borran
  assert.deepEqual(JSON.parse((await w.get(url())).text), { mode: 'own' });
  assert.equal((await w.get(url('no-es-uuid'))).status, 400);
  assert.deepEqual(JSON.parse((await w.get(url('223e4567-e89b-12d3-a456-426614174000'))).text), { mode: 'off' });   // proyecto sin origen publicado
  w.close(); forgetMode(PID);
});
