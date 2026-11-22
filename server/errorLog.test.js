import test from 'node:test';
import assert from 'node:assert/strict';
import { scrub, normalizeRoute, fingerprint, reportError, setErrorDb, areaForPath } from './errorLog.js';

test('scrub: quita tokens, llaves y correos; deja ids y texto normal', () => {
  const uuid = '3bf4efa0-1111-4222-8333-444455556666';
  assert.equal(scrub('fallo con Bearer abc123def456ghi789'), 'fallo con Bearer [token]');
  assert.ok(!scrub('x eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.firma123abc').includes('eyJ'));
  assert.ok(!scrub('key sk-ant-api03-ABCDEFGHIJKLMNOP').includes('ABCDEFGH'));
  assert.ok(!scrub('usuario ana.perez@gmail.com no pudo').includes('ana.perez'));
  assert.ok(!scrub('api_key=SUPERSECRETVALUE123 falló').includes('SUPERSECRET'));
  assert.ok(!scrub('mezcla a1b2c3d4e5f6g7h8i9j0k1l2m3n4').includes('a1b2c3d4e5f6'));
  assert.ok(scrub(`proyecto ${uuid} falló`).includes(uuid));
  assert.equal(scrub('Cannot read properties of undefined'), 'Cannot read properties of undefined');
  assert.equal(scrub('x'.repeat(900)).length, 500);
});

test('rutas e huellas: mismo error en la misma hora agrupa; otra hora, no', () => {
  const r = normalizeRoute('/api/projects/3bf4efa0-1111-4222-8333-444455556666/assets?x=1');
  assert.equal(r, '/api/projects/:id/assets');
  const a = fingerprint(r, 'boom', new Date('2026-11-22T10:05:00Z'));
  assert.equal(a, fingerprint(r, 'boom', new Date('2026-11-22T10:55:00Z')));
  assert.notEqual(a, fingerprint(r, 'boom', new Date('2026-11-22T11:05:00Z')));
  assert.notEqual(a, fingerprint(r, 'otro', new Date('2026-11-22T10:05:00Z')));
});

test('reportError: sin base sólo escribe en consola; con base manda el mensaje ya limpio; nunca lanza', async () => {
  const seen = [];
  const log = console.error; console.error = () => {};
  try {
    setErrorDb(() => null);
    await reportError('wyrd', new Error('sin base'));
    setErrorDb(() => ({ rpc: async (fn, args) => { seen.push([fn, args]); return { error: null }; } }));
    await reportError('sitio', new Error('falló con Bearer abcdef123456789'), { route: '/api/x/3bf4efa0-1111-4222-8333-444455556666', status: 500, userId: 'no-uuid' });
    setErrorDb(() => ({ rpc: async () => { throw new Error('db caída'); } }));
    await reportError('crm', new Error('x'));
    setErrorDb(() => ({ rpc: async () => ({ error: { message: 'tabla no existe' } }) }));
    await reportError('crm', new Error('y'));
  } finally { console.error = log; setErrorDb(() => null); }
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], 'report_app_error');
  assert.equal(seen[0][1].p_message, 'falló con Bearer [token]');
  assert.equal(seen[0][1].p_route, '/api/x/:id');
  assert.equal(seen[0][1].p_user, null);
});

test('areaForPath', () => {
  assert.equal(areaForPath('/api/crm/charges'), 'crm');
  assert.equal(areaForPath('/api/admin/errors'), 'crm');
  assert.equal(areaForPath('/api/projects/x/static-import/files'), 'sitio');
  assert.equal(areaForPath('/api/chat-forge'), 'wyrd');
});
