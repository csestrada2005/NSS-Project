import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 2b-3 (2026-11-02): la migración 20240118 contra un Postgres real. `revenue_targets` con políticas
// SUSTITUTAS muy abiertas (las reales no se pudieron leer; la migración borra las que haya). crm_role() viene de la 20240116.
const MIGRATION = readFileSync(new URL('../supabase/migrations/20240118000000_crm_targets.sql', import.meta.url), 'utf8');

const BEFORE = `
create table profiles (id uuid primary key references auth.users(id), email text, role text);
create function public.crm_role() returns text language sql stable security definer set search_path = public as $$ select role from public.profiles where id = auth.uid() $$;
grant execute on function public.crm_role() to authenticated, service_role;
create table revenue_targets (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), year integer not null, month integer not null, target numeric not null);
alter table revenue_targets enable row level security;
create policy "todo abierto" on revenue_targets for all using (true) with check (true);
`;

async function world(applyMigration = true) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, role) values ($1, $2, $3)', [id, email, role]);
    return { id };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'), nobody: await u('x@gmail.com', null) };
  await db.query(`insert into revenue_targets (user_id, year, month, target) values ($1, 2026, 11, 25000), ($2, 2026, 11, 40000)`, [U.v1.id, U.v2.id]);
  if (applyMigration) await db.exec(`begin;\n${MIGRATION}\ncommit;`);
  const q = (who, sql, params) => asUser(db, who.id, () => db.query(sql, params));
  return { db, U, q };
}

test('ANTES: cualquiera podía leer y cambiar la meta de otro', async () => {
  const w = await world(false);
  assert.equal((await w.q(w.U.v2, 'select count(*)::int n from revenue_targets')).rows[0].n, 2);
  assert.equal((await w.q(w.U.v2, 'update revenue_targets set target = 1')).affectedRows, 2);
});

test('T0 cada vendedor lee SOLO su meta; el admin lee todas; sin rol no ve ninguna', async () => {
  const w = await world();
  assert.deepEqual((await w.q(w.U.v1, 'select target::int t from revenue_targets')).rows, [{ t: 25000 }]);
  assert.deepEqual((await w.q(w.U.v2, 'select target::int t from revenue_targets')).rows, [{ t: 40000 }]);
  assert.equal((await w.q(w.U.admin, 'select count(*)::int n from revenue_targets')).rows[0].n, 2);
  assert.equal((await w.q(w.U.nobody, 'select count(*)::int n from revenue_targets')).rows[0].n, 0);
});

test('T1 el vendedor no cambia, borra ni se crea metas (ni la suya); el admin sí las fija', async () => {
  const w = await world();
  assert.equal((await w.q(w.U.v1, 'update revenue_targets set target = 999999')).affectedRows ?? 0, 0);
  assert.equal((await w.q(w.U.v1, 'delete from revenue_targets')).affectedRows ?? 0, 0);
  await assert.rejects(() => w.q(w.U.v1, `insert into revenue_targets (user_id, year, month, target) values ($1, 2026, 12, 1)`, [w.U.v1.id]), /row-level security/);
  await w.q(w.U.admin, `insert into revenue_targets (user_id, year, month, target) values ($1, 2026, 12, 30000)`, [w.U.v1.id]);
  assert.equal((await w.q(w.U.admin, `update revenue_targets set target = 31000 where month = 12`)).affectedRows, 1);
  assert.equal((await w.q(w.U.v1, 'select count(*)::int n from revenue_targets')).rows[0].n, 2);
});
