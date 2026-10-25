import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allowedInfra, filterPatterns, ADMIN_ONLY } from '../src/utils/infraLock.js';
import { materializeModules, modulesToInstall } from '../src/utils/moduleMaterialize.js';
import { MODULES, MODULE_MANIFEST_PATH } from '../src/services/modules/catalog.js';
import { signupWanted, configureAuthSignup } from './authSignup.js';

// 2026-10-22 — bloque C: modalidades del módulo de cuentas y registro público.
const REQ = 'Quiero un formulario de contacto que guarde los mensajes';
const lead = { claims: [{ kind: 'data', quote: 'un formulario de contacto que guarde los mensajes' }], request: REQ };

test('«guardar datos» sin señal de cuentas autoriza el módulo SOLO-ADMIN y nada más (sin recetas del panel de cliente)', () => {
  const v = allowedInfra(lead);
  assert.equal(v.accountsMode, 'admin');
  assert.ok(v.allowed.has('auth') && v.allowed.has(ADMIN_ONLY));
  assert.deepEqual(filterPatterns(['nebu-client-owned-rows', 'nebu-roles-has-role', 'nebu-public-form-safe'], v.allowed).removed.map((r) => r.id), ['nebu-client-owned-rows']);
  // sin señal de datos ni de cuentas: nada
  assert.equal(allowedInfra({ claims: [], request: 'Una página para mi panadería' }).accountsMode, null);
});

test('con señal explícita de cuentas la modalidad es «clientes» y el panel de cliente entra', () => {
  const v = allowedInfra({ claims: [{ kind: 'auth', quote: 'cada clienta tenga su cuenta' }, lead.claims[0]], request: `${REQ}. Quiero que cada clienta tenga su cuenta` });
  assert.equal(v.accountsMode, 'clientes');
  assert.ok(!v.allowed.has(ADMIN_ONLY));
  assert.deepEqual(filterPatterns(['nebu-client-owned-rows'], v.allowed).removed, []);
});

test('el módulo se instala en modalidad admin; el manifiesto lo guarda; sin señal de datos no se instala', () => {
  const v = allowedInfra(lead);
  assert.deepEqual(modulesToInstall(new Map(), MODULES, MODULE_MANIFEST_PATH, { allowed: v.allowed, init: true }).map((m) => m.id), ['accounts']);
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, { allowed: v.allowed, init: true });
  assert.equal(JSON.parse(r.files.get(MODULE_MANIFEST_PATH)).modules.accounts.mode, 'admin');
  assert.deepEqual(materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['data']), init: true }).installed, []);
});

test('proyecto en modalidad admin: pedir sólo otro formulario NO sube a «clientes»; pedir cuentas explícitas SÍ, y queda en el manifiesto', () => {
  const first = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, { allowed: allowedInfra(lead).allowed, init: true });
  const files = first.files;
  const again = allowedInfra({ ...lead, files });
  assert.equal(again.accountsMode, 'admin', 'el módulo ya instalado en admin se mantiene admin');
  assert.ok(again.allowed.has(ADMIN_ONLY));
  const same = materializeModules(files, MODULES, MODULE_MANIFEST_PATH, { allowed: again.allowed });
  assert.equal(same.manifestChanged, false);

  const up = allowedInfra({ claims: [{ kind: 'auth', quote: 'cada clienta tenga su cuenta' }], request: 'Quiero que cada clienta tenga su cuenta', files });
  assert.equal(up.accountsMode, 'clientes');
  const upgraded = materializeModules(files, MODULES, MODULE_MANIFEST_PATH, { allowed: up.allowed });
  assert.equal(upgraded.manifestChanged, true);
  assert.equal(JSON.parse(upgraded.files.get(MODULE_MANIFEST_PATH)).modules.accounts.mode, 'clientes');
  // y no baja otra vez
  assert.equal(allowedInfra({ ...lead, files: upgraded.files }).accountsMode, 'clientes');
});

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

// 2026-10-25 — bloque 3b: una edición rápida (sin lectura del pedido) NO sube un sitio solo-admin a «clientes».
import { allowedKeepingMode } from '../src/utils/moduleMaterialize.js';

test('edición rápida: con los permisos que conservan la modalidad el sitio solo-admin sigue solo-admin (con un Set vacío subía a «clientes»)', () => {
  const v = allowedInfra(lead);
  const installed = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, { allowed: v.allowed, init: true }).files;
  const modeOf = (files) => JSON.parse(files.get(MODULE_MANIFEST_PATH)).modules.accounts.mode;
  assert.equal(modeOf(installed), 'admin');
  assert.equal(modeOf(materializeModules(installed, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set() }).files), 'clientes', 'el bug que había');
  assert.equal(modeOf(materializeModules(installed, MODULES, MODULE_MANIFEST_PATH, { allowed: allowedKeepingMode(installed, MODULE_MANIFEST_PATH) }).files), 'admin');
  // sitio ya en «clientes» o sin manifiesto: nada que conservar
  assert.equal(allowedKeepingMode(new Map(), MODULE_MANIFEST_PATH).size, 0);
});
