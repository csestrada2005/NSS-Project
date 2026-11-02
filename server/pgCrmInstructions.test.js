import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 7b (2026-11-02): la migración 20240124 contra un Postgres real, encadenada después de la 20240116.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');

const BEFORE = `
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
create table profiles (id uuid primary key references auth.users(id), email text, full_name text, role text, created_at timestamptz not null default now());
alter table profiles enable row level security;
create policy "profiles: own read" on profiles for select using (auth.uid() = id);
create table contacts (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), name text not null, email text, phone text, type text, status text, created_at timestamptz not null default now());
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    mkt: await u('m@nebustudio.com', 'marketing'), dev: await u('d@nebustudio.com', 'dev'), c1: await u('c@gmail.com', 'cliente') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240124000000_crm_role_instructions')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const save = (who, role, body) => q(who, 'insert into crm_role_instructions (role, body, updated_by) values ($1, $2, $3) on conflict (role) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now()', [role, body, who.id]);
  return { db, U, q, save };
}

test('I1 el admin escribe y reescribe las instrucciones de cada rol', async () => {
  const w = await world();
  await w.save(w.U.admin, 'vendedor', 'Reclama leads del Pool.');
  await w.save(w.U.admin, 'vendedor', 'Reclama leads del Pool y llama en 24 h.');
  await w.save(w.U.admin, 'marketing', 'Sube el carrusel los lunes.');
  const r = (await w.q(w.U.admin, 'select role, body from crm_role_instructions order by role')).rows;
  assert.deepEqual(r.map((x) => x.role), ['marketing', 'vendedor']);
  assert.match(r[1].body, /24 h/);
});

test('I2 cada quien lee sólo el texto de su rol (dos vendedores leen el mismo)', async () => {
  const w = await world();
  await w.save(w.U.admin, 'vendedor', 'V');
  await w.save(w.U.admin, 'marketing', 'M');
  for (const [who, expected] of [[w.U.v1, ['vendedor']], [w.U.v2, ['vendedor']], [w.U.mkt, ['marketing']]]) {
    assert.deepEqual((await w.q(who, 'select role from crm_role_instructions')).rows.map((x) => x.role), expected, who.email);
  }
  for (const who of [w.U.dev, w.U.c1]) assert.equal((await w.q(who, 'select * from crm_role_instructions')).rows.length, 0, who.email);
});

test('I3 nadie más que el admin escribe, ni siquiera el de ese rol', async () => {
  const w = await world();
  await w.save(w.U.admin, 'vendedor', 'Original');
  for (const who of [w.U.v1, w.U.mkt, w.U.dev, w.U.c1]) await assert.rejects(w.save(who, 'vendedor', 'Hackeado'), who.email);
  assert.equal((await w.q(w.U.v1, `update crm_role_instructions set body = 'x' where role = 'vendedor' returning 1`)).rows.length, 0);
  assert.equal((await w.q(w.U.v1, `delete from crm_role_instructions where role = 'vendedor' returning 1`)).rows.length, 0);
  assert.equal((await w.db.query('select body from crm_role_instructions')).rows[0].body, 'Original');
});

test('I4 sólo hay instrucciones para los 5 roles de equipo (no dev, admin ni cliente) y el texto tiene tope', async () => {
  const w = await world();
  for (const r of ['dev', 'admin', 'cliente']) await assert.rejects(w.save(w.U.admin, r, 'x'), r);
  await assert.rejects(w.save(w.U.admin, 'vendedor', 'x'.repeat(20001)));
  await w.save(w.U.admin, 'socio', 'ok');
});
