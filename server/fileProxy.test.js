import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileProxy } from './fileProxy.js';
import { ownFileUrl } from '../src/utils/fileUrl.js';

const TOKEN = 'a'.repeat(40) + '.' + 'b'.repeat(40);
const mkRes = () => { const r = { code: 0, headers: {}, body: null, status(c) { r.code = c; return r; }, setHeader(k, v) { r.headers[k] = v; }, send(b) { r.body = b; return r; } }; return r; };
const up = (type, ok = true) => async () => ({ ok, headers: { get: () => type }, arrayBuffer: async () => new TextEncoder().encode('data').buffer });
const run = async (params, query, fetchImpl) => { const res = mkRes(); await fileProxy({ supabaseUrl: 'https://p.supabase.co', fetchImpl })({ params, query }, res); return res; };

test('ownFileUrl: cambia el dominio de Supabase por el nuestro y conserva ruta y firma', () => {
  const s = `https://xyz.supabase.co/storage/v1/object/sign/payment-proofs/uid/1-a%20b.png?token=${TOKEN}`;
  const own = ownFileUrl(s, 'https://nebustudio.app');
  assert.equal(own, `https://nebustudio.app/api/file/payment-proofs/uid/1-a%20b.png?token=${TOKEN}`);
  assert.equal(own.includes('supabase'), false);
  assert.equal(ownFileUrl('https://otro.com/x', 'https://nebustudio.app'), 'https://otro.com/x');   // forma rara: no se rompe
  assert.equal(ownFileUrl('https://x.supabase.co/storage/v1/object/sign/avatars/a.png?token=t', 'https://n.app').includes('/api/file/'), false);   // bucket fuera de la lista
});

test('trae la imagen firmada y la sirve en línea sin exponer supabase', async () => {
  let called = '';
  const r = await run({ bucket: 'payment-proofs', 0: 'uid/1-a b.png' }, { token: TOKEN }, async (u) => { called = u; return up('image/png')(); });
  assert.equal(r.code, 200);
  assert.equal(called, `https://p.supabase.co/storage/v1/object/sign/payment-proofs/uid/1-a%20b.png?token=${TOKEN}`);
  assert.match(r.headers['Content-Disposition'], /^inline/);
  assert.match(r.headers['Content-Security-Policy'], /sandbox/);
});

test('HTML o SVG subidos por un usuario NO se ejecutan en nuestro origen: se descargan', async () => {
  for (const t of ['text/html', 'image/svg+xml', 'application/javascript']) {
    const r = await run({ bucket: 'client-files', 0: 'g/x.html' }, { token: TOKEN }, up(t));
    assert.match(r.headers['Content-Disposition'], /^attachment/, t);
    assert.equal(r.headers['X-Content-Type-Options'], 'nosniff');
  }
});

test('rechaza bucket fuera de la lista, rutas con .., token raro; y un enlace vencido da 404', async () => {
  const never = async () => { throw new Error('no debe llamar a Supabase'); };
  assert.equal((await run({ bucket: 'avatars', 0: 'a.png' }, { token: TOKEN }, never)).code, 400);
  assert.equal((await run({ bucket: 'client-files', 0: '../x' }, { token: TOKEN }, never)).code, 400);
  assert.equal((await run({ bucket: 'client-files', 0: 'a/../../b' }, { token: TOKEN }, never)).code, 400);
  assert.equal((await run({ bucket: 'client-files', 0: 'a.png' }, { token: 'corto' }, never)).code, 400);
  assert.equal((await run({ bucket: 'client-files', 0: 'a.png' }, { token: TOKEN + '&x=1' }, never)).code, 400);
  assert.equal((await run({ bucket: 'client-files', 0: 'a.png' }, { token: TOKEN }, up('image/png', false))).code, 404);
});
