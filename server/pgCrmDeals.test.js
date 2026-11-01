import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 2b-2 (2026-11-02): la migración 20240117 contra un Postgres real. `deals` con las políticas que dejó el
// bloque 1 (Users manage own deals / client_can_view / developer_full_access). crm_role() viene de la 20240116.
const MIGRATION = readFileSync(new URL('../supabase/migrations/20240117000000_crm_deals.sql', import.meta.url), 'utf8');

const BEFORE = `
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
create table profiles (id uuid primary key references auth.users(id), email text, role text);
alter table profiles enable row level security;
create policy "profiles: read" on profiles for select using (true);
create function public.crm_role() returns text language sql stable security definer set search_path = public as $$ select role from public.profiles where id = auth.uid() $$;
grant execute on function public.crm_role() to authenticated, service_role;

create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'prospecting', probability integer not null default 50,
  status text not null default 'draft', created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "client_can_view" on deals for select using (auth.uid() = client_profile_id);
create policy "developer_full_access" on deals for all using (auth.uid() = user_id);
`;

async function world(applyMigration = true) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, role) values ($1, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    client: await u('c@gmail.com', 'cliente') };
  await db.query(`insert into deals (user_id, client_profile_id, title, value, stage) values
    ($1, $3, 'Viejo A', 1000, 'prospecting'), ($1, null, 'Viejo B', 2000, 'qualification'), ($1, null, 'Viejo C', 3000, 'closed_won'), ($2, null, 'De v2', 500, 'negotiation')`, [U.v1.id, U.v2.id, U.client.id]);
  if (applyMigration) await db.exec(`begin;\n${MIGRATION}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const n = async (who, sql, params) => (await q(who, sql, params)).rows[0].n;
  const changed = async (who, sql, params) => (await q(who, sql, params)).affectedRows ?? 0;
  const id = async (title) => (await db.query('select id from deals where title = $1', [title])).rows[0].id;
  return { db, U, q, n, changed, id };
}

test('ANTES: etapas viejas, sin historial ni mensualidad', async () => {
  const w = await world(false);
  assert.equal((await w.db.query(`select count(*)::int n from deals where stage in ('prospecting','qualification')`)).rows[0].n, 2);
  assert.equal((await w.db.query(`select 1 from information_schema.columns where table_name='deals' and column_name='monthly_amount'`)).rows.length, 0);
});

test('D0 deals de hoy: prospecting y qualification pasan a proposal; los cerrados traen fecha; el historial arranca vacío', async () => {
  const w = await world();
  const r = (await w.db.query(`select stage, count(*)::int n from deals group by stage order by stage`)).rows;
  assert.deepEqual(r, [{ stage: 'closed_won', n: 1 }, { stage: 'negotiation', n: 1 }, { stage: 'proposal', n: 2 }]);
  assert.equal((await w.db.query(`select closed_at is not null ok from deals where title = 'Viejo C'`)).rows[0].ok, true);
  assert.equal((await w.db.query('select count(*)::int n from deal_stage_history')).rows[0].n, 0);
});

test('D1 un deal nuevo con una etapa vieja queda en proposal y deja su primera fila de historial', async () => {
  const w = await world();
  const row = (await w.q(w.U.v1, `insert into deals (user_id, title, value, stage) values ($1, 'Nuevo', 100, 'prospecting') returning id, stage`, [w.U.v1.id])).rows[0];
  assert.equal(row.stage, 'proposal');
  const h = (await w.db.query('select from_stage, to_stage, changed_by from deal_stage_history where deal_id = $1', [row.id])).rows;
  assert.deepEqual(h, [{ from_stage: null, to_stage: 'proposal', changed_by: w.U.v1.id }]);
});

test('D2 cambios de etapa: cada uno se registra; cerrar pone fecha y reabrir la quita; cambiar otra cosa no registra nada', async () => {
  const w = await world();
  const d = await w.id('Viejo A');
  await w.q(w.U.v1, `update deals set stage = 'negotiation' where id = $1`, [d]);
  await w.q(w.U.v1, `update deals set stage = 'closed_lost', lost_reason = 'precio' where id = $1`, [d]);
  assert.equal((await w.db.query('select closed_at is not null ok from deals where id = $1', [d])).rows[0].ok, true);
  await w.q(w.U.v1, `update deals set stage = 'negotiation', monthly_amount = 300, deadline = '2026-12-15' where id = $1`, [d]);
  assert.equal((await w.db.query('select closed_at from deals where id = $1', [d])).rows[0].closed_at, null);
  await w.q(w.U.v1, `update deals set value = 1500 where id = $1`, [d]);
  const h = (await w.db.query('select to_stage from deal_stage_history where deal_id = $1', [d])).rows;
  assert.deepEqual(h.map((x) => x.to_stage).sort(), ['closed_lost', 'negotiation', 'negotiation']);
});

test('D3 el servidor (sin sesión) también queda en el historial, con changed_by vacío (pago del anticipo)', async () => {
  const w = await world();
  const d = await w.id('Viejo B');
  await w.db.query(`update deals set stage = 'closed_won', status = 'closed_won' where id = $1`, [d]);
  const h = (await w.db.query('select to_stage, changed_by from deal_stage_history where deal_id = $1', [d])).rows;
  assert.deepEqual(h, [{ to_stage: 'closed_won', changed_by: null }]);
});

test('D4 quién ve qué: cada vendedor sus deals y su historial; el admin todo; el cliente su deal pero no el historial', async () => {
  const w = await world();
  await w.q(w.U.v1, `update deals set stage = 'negotiation' where title = 'Viejo A'`);
  await w.q(w.U.v2, `update deals set stage = 'closed_lost' where title = 'De v2'`);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from deals'), 3);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from deals'), 1);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from deal_stage_history'), 1);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from deal_stage_history'), 1);
  assert.equal(await w.n(w.U.admin, 'select count(*)::int n from deals'), 4);
  assert.equal(await w.n(w.U.admin, 'select count(*)::int n from deal_stage_history'), 2);
  assert.equal(await w.n(w.U.client, 'select count(*)::int n from deals'), 1);
  assert.equal(await w.n(w.U.client, 'select count(*)::int n from deal_stage_history'), 0);
});

test('D5 v2 no toca los deals de v1; el admin sí; nadie escribe el historial a mano', async () => {
  const w = await world();
  const d = await w.id('Viejo A');
  assert.equal(await w.changed(w.U.v2, `update deals set value = 1 where id = $1`, [d]), 0);
  assert.equal(await w.changed(w.U.v2, `delete from deals where id = $1`, [d]), 0);
  assert.equal(await w.changed(w.U.admin, `update deals set value = 1234 where id = $1`, [d]), 1);
  for (const who of [w.U.v1, w.U.admin, w.U.client]) {
    await assert.rejects(() => w.q(who, `insert into deal_stage_history (deal_id, to_stage) values ($1, 'closed_won')`, [d]), /row-level security|permission denied/);
    assert.equal(await w.changed(who, `delete from deal_stage_history`), 0);
    assert.equal(await w.changed(who, `update deal_stage_history set to_stage = 'x'`), 0);
  }
});

test('D6 mensualidad negativa se rechaza; sin mensualidad es válido', async () => {
  const w = await world();
  const d = await w.id('Viejo A');
  await assert.rejects(() => w.q(w.U.v1, `update deals set monthly_amount = -5 where id = $1`, [d]), /check/);
  assert.equal(await w.changed(w.U.v1, `update deals set monthly_amount = null where id = $1`, [d]), 1);
});
