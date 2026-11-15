import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { GOOGLE_SCOPES, signState, verifyState, safeReturnTo, buildAuthUrl, missingScopes, exchangeCode, checkRefreshToken, returnUrl, sendGmail } from './googleConnector.js';

const idToken = (email) => `x.${Buffer.from(JSON.stringify({ email })).toString('base64url')}.y`;
const fake = (status, body) => async () => ({ ok: status < 400, json: async () => body });
const args = { clientId: 'cid', clientSecret: 'sec', redirectUri: 'https://x/api/google/callback', code: 'c' };

test('state: ida y vuelta, firma falsa, vencido', () => {
  const t = signState('s', { uid: 'u1', returnTo: '/studio/1' }, 1000);
  assert.equal(verifyState('s', t, 2000).uid, 'u1');
  assert.equal(verifyState('otro', t, 2000), null);
  assert.equal(verifyState('s', t + 'a', 2000), null);
  assert.equal(verifyState('s', t, 1000 + 11 * 60 * 1000), null);
  assert.equal(verifyState('s', 'basura', 2000), null);
});

test('returnTo: sólo rutas internas', () => {
  assert.equal(safeReturnTo('/studio/abc?x=1'), '/studio/abc?x=1');
  for (const bad of ['https://evil.com', '//evil.com', 'javascript:1', undefined, '/a b']) assert.equal(safeReturnTo(bad), '/forge');
  assert.equal(returnUrl('https://nebustudio.app', '/studio/1?x=2', 'ok'), 'https://nebustudio.app/studio/1?x=2&google=ok');
});

test('URL de Google pide los 4 permisos, offline y consent', () => {
  const u = new URL(buildAuthUrl({ clientId: 'cid', redirectUri: 'https://x/cb', state: 's' }));
  const scope = u.searchParams.get('scope').split(' ');
  for (const s of GOOGLE_SCOPES) assert.ok(scope.includes(s));
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.equal(u.searchParams.get('prompt'), 'consent');
});

test('permisos desmarcados se detectan', () => {
  assert.deepEqual(missingScopes(GOOGLE_SCOPES.join(' ')), []);
  assert.deepEqual(missingScopes(GOOGLE_SCOPES.slice(1).join(' ')), [GOOGLE_SCOPES[0]]);
});

test('exchangeCode: ok, permisos incompletos, fallo de Google, sin refresh', async () => {
  const full = GOOGLE_SCOPES.join(' ');
  const ok = await exchangeCode({ ...args, fetchFn: fake(200, { access_token: 'a', refresh_token: 'r', scope: full, id_token: idToken('a@b.com') }) });
  assert.deepEqual(ok, { ok: true, refreshToken: 'r', scope: full, email: 'a@b.com' });
  const part = await exchangeCode({ ...args, fetchFn: fake(200, { access_token: 'a', refresh_token: 'r', scope: GOOGLE_SCOPES[0], id_token: idToken('a@b.com') }) });
  assert.equal(part.reason, 'scopes');
  assert.equal(part.refreshToken, 'r'); // para devolverlo a Google
  assert.equal((await exchangeCode({ ...args, fetchFn: fake(400, { error: 'invalid_grant' }) })).reason, 'exchange');
  assert.equal((await exchangeCode({ ...args, fetchFn: fake(200, { access_token: 'a', scope: full, id_token: idToken('a@b.com') }) })).reason, 'no_refresh');
});

test('checkRefreshToken: ok, revocado, error de red', async () => {
  const a = { clientId: 'c', clientSecret: 's', refreshToken: 'r' };
  assert.equal(await checkRefreshToken({ ...a, fetchFn: fake(200, { access_token: 'a' }) }), 'ok');
  assert.equal(await checkRefreshToken({ ...a, fetchFn: fake(400, { error: 'invalid_grant' }) }), 'revoked');
  assert.equal(await checkRefreshToken({ ...a, fetchFn: fake(500, {}) }), 'error');
  assert.equal(await checkRefreshToken({ ...a, fetchFn: async () => { throw new Error('red'); } }), 'error');
});

test('sendGmail: si Google rechaza el envío, el log trae el código y el motivo (sin el correo, el destinatario ni el token)', async () => {
  const logs = [];
  const spy = mock.method(console, 'error', (...a) => { logs.push(a.join(' ')); });
  try {
    const bad = await sendGmail({ fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ error: { status: 'FAILED_PRECONDITION', message: 'Mail service not enabled' } }) }), accessToken: 'ya29.SECRETO', to: 'dueno@outlook.com', subject: 'asunto privado', html: '<p>cuerpo privado</p>' });
    assert.equal(bad, false);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /\[gmail\] envío rechazado: HTTP 400 FAILED_PRECONDITION Mail service not enabled/);
    for (const secret of ['ya29', 'SECRETO', 'dueno@outlook.com', 'privado']) assert.ok(!logs[0].includes(secret), secret);
    const throws = await sendGmail({ fetchFn: async () => { throw new Error('red caída'); }, accessToken: 't', to: 'a@b.com', subject: 's', html: 'h' });
    assert.equal(throws, false);
    assert.match(logs[1], /sin respuesta: red caída/);
    logs.length = 0;
    assert.equal(await sendGmail({ fetchFn: fake(200, {}), accessToken: 't', to: 'a@b.com', subject: 's', html: 'h' }), true);
    assert.equal(logs.length, 0);                                               // un envío bueno no deja nada en el log
  } finally { spy.mock.restore(); }
});
