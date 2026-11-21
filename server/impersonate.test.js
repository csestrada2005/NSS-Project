import { test } from 'node:test';
import assert from 'node:assert/strict';
import { impersonation, parseAllowed } from './impersonate.js';

const PROFILES = [
  { id: 'a1', email: 'admin@x.com', full_name: 'Samuel', role: 'admin' },
  { id: 'v1', email: 'p+vendedor@x.com', full_name: 'PRUEBA Vendedor', role: 'vendedor' },
  { id: 'd1', email: 'p+dev@x.com', full_name: 'PRUEBA Dev', role: 'dev' },
  { id: 'ad2', email: 'p+admin@x.com', full_name: 'Otro admin', role: 'admin' },
  { id: 'r1', email: 'real@x.com', full_name: 'Persona real', role: 'vendedor' },
  { id: 'n1', email: 'p+sinrol@x.com', full_name: 'Sin rol', role: null },
];
const mkDb = ({ linkFails = false } = {}) => {
  const calls = { links: [] };
  const q = (filter) => ({
    eq: (col, val) => ({ maybeSingle: async () => ({ data: PROFILES.find((p) => p[col] === val) ?? null, error: null }) }),
    in: async (col, vals) => ({ data: PROFILES.filter((p) => vals.includes(p[col])), error: null }),
  });
  return {
    calls,
    from: () => ({ select: () => q() }),
    auth: { admin: { generateLink: async (a) => { calls.links.push(a); return linkFails ? { data: null, error: { message: 'x' } } : { data: { properties: { hashed_token: 'HASH123' } }, error: null }; } } },
  };
};
const mkRes = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
const setup = (over = {}) => {
  const audits = [];
  const db = over.db ?? mkDb();
  const h = impersonation({ db, enabled: true, allowedRaw: 'p+vendedor@x.com, P+DEV@x.com ,p+admin@x.com,p+sinrol@x.com', writeAudit: async (_d, e) => { audits.push(e); return over.auditOk ?? true; }, ...over.cfg });
  return { h, audits, db };
};
const call = async (fn, userId, body) => { const res = mkRes(); await fn({ userId, body }, res); return res; };

test('parseAllowed: separa por coma, recorta, pasa a minúsculas y quita repetidos y vacíos', () => {
  assert.deepEqual(parseAllowed(' A@x.com,b@x.com,, a@x.com '), ['a@x.com', 'b@x.com']);
  assert.deepEqual(parseAllowed(undefined), []);
});

test('apagada (sin bandera o sin lista): 404 en las dos rutas y no se crea ninguna entrada', async () => {
  for (const cfg of [{ enabled: false }, { allowedRaw: '' }]) {
    const { h, db } = setup({ cfg });
    assert.equal((await call(h.options, 'a1')).code, 404);
    assert.equal((await call(h.start, 'a1', { email: 'p+vendedor@x.com' })).code, 404);
    assert.equal(db.calls.links.length, 0);
  }
});

test('sólo un admin real: una cuenta de prueba (vendedor) o una persona real reciben 403, también para encadenar otra entrada', async () => {
  const { h, db, audits } = setup();
  for (const who of ['v1', 'd1', 'r1', 'ghost']) {
    assert.equal((await call(h.options, who)).code, 403, who);
    assert.equal((await call(h.start, who, { email: 'p+dev@x.com' })).code, 403, who);
  }
  assert.equal(db.calls.links.length, 0);
  assert.equal(audits.length, 0);
});

test('entrar: admin a una cuenta de la lista → entrega la entrada de un solo uso, deja el renglón en el historial y no manda correo', async () => {
  const { h, db, audits } = setup();
  const r = await call(h.start, 'a1', { email: ' P+Vendedor@x.com ' });
  assert.deepEqual([r.code, r.body], [200, { tokenHash: 'HASH123', email: 'p+vendedor@x.com' }]);
  assert.deepEqual(db.calls.links, [{ type: 'magiclink', email: 'p+vendedor@x.com' }]);
  assert.deepEqual([audits[0].actor_id, audits[0].action, audits[0].subject_id, audits[0].new_value], ['a1', 'impersonate_start', 'v1', { email: 'p+vendedor@x.com', role: 'vendedor' }]);
});

test('rechaza: correo fuera de la lista (persona real), cuenta admin aunque esté en la lista, cuenta sin rol o que no existe', async () => {
  const { h, db, audits } = setup();
  for (const email of ['real@x.com', 'p+admin@x.com', 'p+sinrol@x.com', 'nadie@x.com', '', undefined]) {
    assert.equal((await call(h.start, 'a1', { email })).code, 403, String(email));
  }
  assert.equal(db.calls.links.length, 0);
  assert.equal(audits.length, 0);
});

test('si el historial no se puede escribir NO se entra; si Supabase no da la entrada, 502', async () => {
  const a = setup({ auditOk: false });
  assert.equal((await call(a.h.start, 'a1', { email: 'p+dev@x.com' })).code, 503);
  assert.equal(a.db.calls.links.length, 0);
  const b = setup({ db: mkDb({ linkFails: true }) });
  assert.equal((await call(b.h.start, 'a1', { email: 'p+dev@x.com' })).code, 502);
});

test('opciones: sólo cuentas de la lista que existen y no son admin, con su rol', async () => {
  const { h } = setup();
  const r = await call(h.options, 'a1');
  assert.deepEqual(r.body.accounts.map((a) => [a.email, a.role]).sort(), [['p+dev@x.com', 'dev'], ['p+vendedor@x.com', 'vendedor']]);
});

test('en el servidor real: sin sesión las dos rutas dan 401 (van detrás de requireAuth) y, apagada la puerta, un admin recibiría 404', async () => {
  const { app } = await import('../server.js');
  const srv = app.listen(0);
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    assert.equal((await fetch(`${base}/api/impersonate/options`)).status, 401);
    assert.equal((await fetch(`${base}/api/impersonate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":"a@b.com"}' })).status, 401);
  } finally { srv.close(); }
});
