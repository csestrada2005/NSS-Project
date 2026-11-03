import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Propuesta» del Plan NEBU (bloque A, 2026-11-03): la migración 20240136 contra un Postgres real.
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
create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, type text not null, title text not null, body text, payload jsonb, read boolean not null default false, created_at timestamptz not null default now());
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', scope_description text, timeline text, created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240136000000_crm_proposals'];

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'), dev: await u('d@nebustudio.com', 'dev') };
  await db.exec(`begin;\n${CHAIN.map(mig).join('\n')}\ncommit;`);
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const deal = (await db.query(`insert into deals (user_id, title, value) values ($1, 'Oribela', 0) returning id`, [U.v1.id])).rows[0].id;
  return { db, U, q, deal };
}

test('R1 el vendedor dueño crea y edita su propuesta con los valores por defecto del Plan NEBU; el JSON de piezas trae las 5', async () => {
  const w = await world();
  await w.q(w.U.v1, `insert into crm_proposals (deal_id, client_company, client_email) values ($1, 'Oribela', 'omar@oribela.com')`, [w.deal]);
  const r = (await w.q(w.U.v1, 'select promo_monthly, list_monthly, valid_days, components from crm_proposals')).rows[0];
  assert.deepEqual([Number(r.promo_monthly), Number(r.list_monthly), r.valid_days], [25000, 30000, 5]);
  assert.deepEqual(Object.keys(r.components).sort(), ['anuncios', 'capacitacion', 'mejoras', 'sistema', 'web']);
  await w.q(w.U.v1, `update crm_proposals set promo_monthly = 37000, list_monthly = 45500, transcript = 'hola' where deal_id = $1`, [w.deal]);
  assert.equal(Number((await w.q(w.U.v1, 'select promo_monthly from crm_proposals')).rows[0].promo_monthly), 37000);
});

test('R2 otro vendedor, el dev y nadie más ven o escriben la propuesta; el admin sí', async () => {
  const w = await world();
  await w.q(w.U.v1, `insert into crm_proposals (deal_id) values ($1)`, [w.deal]);
  for (const who of [w.U.v2, w.U.dev]) {
    assert.equal((await w.q(who, 'select * from crm_proposals')).rows.length, 0);
    await assert.rejects(w.q(who, `insert into crm_proposals (deal_id) values ($1)`, [w.deal]));
  }
  assert.equal((await w.q(w.U.admin, 'select * from crm_proposals')).rows.length, 1);
});

test('R3 el vendedor NO puede falsear el envío (sent_at, sent_to, valid_until); el servidor sí; en un insert se ignoran', async () => {
  const w = await world();
  await w.q(w.U.v1, `insert into crm_proposals (deal_id, sent_at, sent_to, valid_until) values ($1, now(), 'x@y.co', '2026-12-01')`, [w.deal]);
  assert.deepEqual((await w.db.query('select sent_at, sent_to, valid_until from crm_proposals')).rows[0], { sent_at: null, sent_to: null, valid_until: null });
  await assert.rejects(w.q(w.U.v1, `update crm_proposals set sent_at = now() where deal_id = $1`, [w.deal]), /server/);
  await assert.rejects(w.q(w.U.v1, `update crm_proposals set valid_until = '2026-12-01' where deal_id = $1`, [w.deal]), /server/);
  await w.db.query(`update crm_proposals set sent_at = now(), sent_to = 'omar@oribela.com', valid_until = '2026-11-10' where deal_id = $1`, [w.deal]);   // sesión de servidor (superusuario del harness)
  assert.ok((await w.db.query('select sent_at from crm_proposals')).rows[0].sent_at);
  await w.q(w.U.v1, `update crm_proposals set transcript = 'sigue editable' where deal_id = $1`, [w.deal]);
});

test('R4 la forma de pago ganada va completa o no va (esquema, precio y total juntos); valores fuera de rango se rechazan', async () => {
  const w = await world();
  await w.q(w.U.v1, `insert into crm_proposals (deal_id) values ($1)`, [w.deal]);
  await assert.rejects(w.q(w.U.v1, `update crm_proposals set won_scheme = 'tres' where deal_id = $1`, [w.deal]));
  await w.q(w.U.v1, `update crm_proposals set won_scheme = 'contado', won_price = 'promo', won_total = 60000 where deal_id = $1`, [w.deal]);
  await assert.rejects(w.q(w.U.v1, `update crm_proposals set won_scheme = 'otro', won_price = 'promo', won_total = 1 where deal_id = $1`, [w.deal]));
  await assert.rejects(w.q(w.U.v1, `update crm_proposals set promo_monthly = 0 where deal_id = $1`, [w.deal]));
  await assert.rejects(w.q(w.U.v1, `update crm_proposals set valid_days = 0 where deal_id = $1`, [w.deal]));
});
