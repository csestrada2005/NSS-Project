import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureProjectDb, findOrphanDatabases } from './ensureProjectDb.js';

// La base "se termina sola" (2026-10-13): cada paso mira si ya está hecho.

const EMPTY = { ref: null, url: null, anonKey: null, serviceKeyEnc: null };

function deps(over = {}) {
  const calls = { create: 0, status: 0, keys: 0, saves: [], probe: 0, bootstrap: 0, sleeps: 0 };
  const d = {
    createProject: async () => { calls.create += 1; return { ok: true, ref: 'newref' }; },
    getStatus: async () => { calls.status += 1; return 'ACTIVE_HEALTHY'; },
    getKeys: async () => { calls.keys += 1; return { anon: 'anon-k', service: 'svc-k' }; },
    save: async (patch) => { calls.saves.push(patch); },
    probeContract: async () => { calls.probe += 1; return false; },
    bootstrap: async () => { calls.bootstrap += 1; return { attempts: 1 }; },
    encrypt: (s) => `enc(${s})`,
    sleep: async () => { calls.sleeps += 1; },
    ...over,
  };
  return { d, calls };
}

test('base nueva: la dirección se guarda ANTES de esperar a Supabase', async () => {
  const order = [];
  const { d, calls } = deps({
    save: async (patch) => { order.push(Object.keys(patch).join(',')); },
    getStatus: async () => { order.push('status'); return 'ACTIVE_HEALTHY'; },
  });
  const r = await ensureProjectDb(EMPTY, d);
  assert.equal(r.state, 'ready');
  assert.equal(r.created, true);
  assert.equal(r.contract, 'installed');
  assert.deepEqual(order[0], 'supabase_project_ref,supabase_project_url');
  assert.equal(order[1], 'status');
  assert.equal(calls.create, 1);
});

test('Supabase tarda demasiado: queda "preparando", con la dirección ya guardada', async () => {
  const { d, calls } = deps({ getStatus: async () => 'COMING_UP' });
  const r = await ensureProjectDb(EMPTY, d, { maxPolls: 3 });
  assert.deepEqual(r, { state: 'preparing', ref: 'newref' });
  assert.equal(calls.saves.length, 1);
  assert.equal(calls.saves[0].supabase_project_ref, 'newref');
  assert.equal(calls.keys, 0);
});

test('después de un corte: con ref pero sin llaves, NO crea otra base', async () => {
  const { d, calls } = deps();
  const r = await ensureProjectDb({ ref: 'oldref', url: 'https://oldref.supabase.co', anonKey: null, serviceKeyEnc: null }, d);
  assert.equal(r.state, 'ready');
  assert.equal(r.created, false);
  assert.equal(calls.create, 0);
  assert.deepEqual(calls.saves[0], {
    supabase_project_url: 'https://oldref.supabase.co',
    supabase_anon_key: 'anon-k',
    supabase_service_role_key_enc: 'enc(svc-k)',
  });
});

test('base completa y sana: no toca nada', async () => {
  const { d, calls } = deps({ probeContract: async () => true });
  const r = await ensureProjectDb({ ref: 'r', url: 'u', anonKey: 'a', serviceKeyEnc: 'e' }, d);
  assert.equal(r.state, 'ready');
  assert.equal(r.contract, 'present');
  assert.equal(calls.create + calls.status + calls.keys + calls.bootstrap + calls.saves.length, 0);
});

test('contrato que falta (caso clínica): se instala sin crear otra base', async () => {
  const { d, calls } = deps();
  const r = await ensureProjectDb({ ref: 'r', url: 'u', anonKey: 'a', serviceKeyEnc: 'e' }, d);
  assert.equal(r.contract, 'installed');
  assert.equal(calls.bootstrap, 1);
  assert.equal(calls.create, 0);
});

test('modo "sólo terminar": sin base no crea nada', async () => {
  const { d, calls } = deps();
  assert.deepEqual(await ensureProjectDb(EMPTY, d, { create: false }), { state: 'none' });
  assert.equal(calls.create, 0);
});

test('fallos: creación rechazada y contrato imposible', async () => {
  const rejected = deps({ createProject: async () => ({ ok: false, error: 'quota' }) });
  assert.deepEqual(await ensureProjectDb(EMPTY, rejected.d), { state: 'failed', status: 502, error: 'quota' });
  assert.equal(rejected.calls.saves.length, 0);

  const broken = deps({ bootstrap: async () => { throw new Error('28P01'); } });
  const r = await ensureProjectDb({ ref: 'r', url: 'u', anonKey: 'a', serviceKeyEnc: 'e' }, broken.d);
  assert.equal(r.state, 'failed');
  assert.equal(r.ref, 'r');
  assert.match(r.error, /28P01/);
});

test('huérfanas: sólo nebu-… de la organización, sin la principal ni las conocidas', () => {
  const projects = [
    { id: 'aaa', name: 'nebu-1111', organization_id: 'org', status: 'ACTIVE_HEALTHY', created_at: 't1' },
    { id: 'bbb', name: 'nebu-2222', organization_id: 'org' },
    { id: 'main', name: 'nebu-main', organization_id: 'org' },
    { id: 'ccc', name: 'otro-proyecto', organization_id: 'org' },
    { id: 'ddd', name: 'nebu-3333', organization_id: 'otra-org' },
  ];
  assert.deepEqual(findOrphanDatabases(projects, ['bbb'], { orgId: 'org', mainRef: 'main' }), [
    { ref: 'aaa', name: 'nebu-1111', status: 'ACTIVE_HEALTHY', createdAt: 't1' },
  ]);
});
