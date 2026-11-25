import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODULES, MODULE_MANIFEST_PATH } from '../src/services/modules/catalog.js';
import { signupWanted, configureAuthSignup } from './authSignup.js';

// 2026-10-22 — bloque C: modalidades del módulo de cuentas y registro público.
const REQ = 'Quiero un formulario de contacto que guarde los mensajes';
const lead = { claims: [{ kind: 'data', quote: 'un formulario de contacto que guarde los mensajes' }], request: REQ };

test('proyecto viejo sin campo mode: no se toca el registro público; con mode se pide un solo campo', async () => {
  assert.equal(signupWanted(JSON.stringify({ modules: { accounts: { version: '2.0.0' } } })), null);
  assert.equal(signupWanted('no es json'), null);
  assert.deepEqual(signupWanted(JSON.stringify({ modules: { accounts: { mode: 'admin' } } })), { disableSignup: true });
  assert.deepEqual(signupWanted(JSON.stringify({ modules: { accounts: { mode: 'clientes' } } })), { disableSignup: false });

  const calls = [];
  let stored = { site_url: 'https://x.test', uri_allow_list: 'a,b', disable_signup: false };
  const fake = async (url, init = {}) => {
    calls.push([init.method ?? 'GET', init.body]);
    if (init.method === 'PATCH') stored = { ...stored, ...JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => stored };
  };
  assert.deepEqual(await configureAuthSignup('ref1', 'TOKEN', true, fake), { verified: true });
  assert.deepEqual(calls[0], ['PATCH', '{"disable_signup":true}'], 'un solo campo, sin tocar site_url ni la lista');
  assert.equal(stored.uri_allow_list, 'a,b');
  // si Supabase ignora el campo, no se da por bueno
  const ignore = async () => ({ ok: true, status: 200, json: async () => ({ disable_signup: false }) });
  assert.deepEqual(await configureAuthSignup('ref1', 'TOKEN', true, ignore), { verified: false });
  // un fallo nunca lleva el token
  const bad = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(() => configureAuthSignup('ref1', 'TOKEN-SECRETO', true, bad), (e) => e.message === 'PATCH config/auth 403');
});

test('el token de gestión nunca va a un log ni a una respuesta (condición de seguridad 1)', () => {
  const src = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const leaks = src.split('\n').filter((l) => /(console\.(log|warn|error|info)|res\.(json|send))\s*\(.*SUPABASE_MANAGEMENT_TOKEN/.test(l)
    && !/!SUPABASE_MANAGEMENT_TOKEN/.test(l));
  assert.deepEqual(leaks, []);
});
