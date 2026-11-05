import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Pagos al equipo» (2026-11-03): la migración 20240138 contra un Postgres real. Lo importante: el dev ve sólo lo suyo y sólo puede PEDIR.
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
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, amount numeric not null, status text not null,
  description text, invoice_number text, due_date date, deal_id uuid, created_at timestamptz not null default now());
alter table payments enable row level security;
create policy "payments: own" on payments for select using (auth.uid() = user_id);
create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), initial_prompt text, name text not null, created_at timestamptz not null default now());
create table forge_credit_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, project_id uuid, type text not null, amount_credits integer not null default 0, cost_usd numeric, created_at timestamptz not null default now());
alter table forge_credit_transactions enable row level security;
create policy "tx: own" on forge_credit_transactions for select using (auth.uid() = user_id);
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', scope_description text, timeline text, created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel',
  '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix', '20240138000000_crm_team_payouts', '20240141000000_crm_seller_commission'];


async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'), fin: await u('f@nebustudio.com', 'finanzas'), dev1: await u('d1@nebustudio.com', 'dev'),
    dev2: await u('d2@nebustudio.com', 'dev'), c1: await u('c1@gmail.com', 'cliente') };
  await db.exec(['begin;', ...CHAIN.map(mig), 'commit;'].join(String.fromCharCode(10)));
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  return { U, q, db };
}
const forbidden = (p) => assert.rejects(p, /FORBIDDEN/);

test('el admin registra pagos a devs; cada dev ve SÓLO los suyos', async () => {
  const { U, q } = await world();
  await q(U.admin, 'select public.crm_team_payout_add($1, 2000, $2, true)', [U.dev1.id, 'Oribela']);
  await q(U.admin, 'select public.crm_team_payout_add($1, 2000, $2, false)', [U.dev2.id, 'Luna']);
  const all = (await q(U.admin, 'select public.crm_team_payouts_list() as l')).rows[0].l;
  assert.equal(all.length, 2);
  const mine = (await q(U.dev1, 'select public.crm_team_payouts_list() as l')).rows[0].l;
  assert.deepEqual(mine.map((x) => [x.concept, x.status]), [['Oribela', 'pagado']]);
});

test('el dev puede pedir un pago (queda solicitado) y no puede aprobarlo ni registrar a otro', async () => {
  const { U, q } = await world();
  const id = (await q(U.dev1, 'select public.crm_team_payout_request(2000, $1) as id', ['Proyecto Sol'])).rows[0].id;
  assert.equal((await q(U.dev1, 'select public.crm_team_payouts_list() as l')).rows[0].l[0].status, 'solicitado');
  await forbidden(q(U.dev1, `select public.crm_team_payout_set_status($1, 'pagado')`, [id]));
  await forbidden(q(U.dev1, 'select public.crm_team_payout_add($1, 5, $2, true)', [U.dev1.id, 'x']));
  await forbidden(q(U.dev1, 'select public.crm_team_payout_delete($1)', [id]));
  await q(U.admin, `select public.crm_team_payout_set_status($1, 'por_pagar')`, [id]);
  await q(U.admin, `select public.crm_team_payout_set_status($1, 'pagado')`, [id]);
  const row = (await q(U.dev1, 'select public.crm_team_payouts_list() as l')).rows[0].l[0];
  assert.equal(row.status, 'pagado');
  assert.ok(row.paid_at);
});

test('cliente no ve ni pide nada; el vendedor ve sólo lo suyo y no pide; la tabla no se lee directo', async () => {
  const { U, q } = await world();
  await forbidden(q(U.c1, 'select public.crm_team_payouts_list()'));
  for (const who of [U.v1, U.c1]) await forbidden(q(who, 'select public.crm_team_payout_request(1, $1)', ['x']));
  assert.equal((await q(U.dev1, 'select * from public.crm_team_payouts')).rows.length, 0);
});

test('vendedor: finanzas le registra su comisión; él ve sólo la suya y no puede escribir; finanzas administra', async () => {
  const { U, q } = await world();
  await q(U.fin, 'select public.crm_team_payout_add($1, 300, $2, false)', [U.v1.id, 'Comisión Oribela']);
  await q(U.admin, 'select public.crm_team_payout_add($1, 900, $2, true)', [U.v2.id, 'Comisión Luna']);
  const mine = (await q(U.v1, 'select public.crm_team_payouts_list() as l')).rows[0].l;
  assert.deepEqual(mine.map((x) => [x.concept, x.status, x.person_role]), [['Comisión Oribela', 'por_pagar', 'vendedor']]);
  assert.equal((await q(U.fin, 'select public.crm_team_payouts_list() as l')).rows[0].l.length, 2);
  await forbidden(q(U.v1, 'select public.crm_team_payout_add($1, 5, $2, true)', [U.v1.id, 'x']));
  await forbidden(q(U.v1, `select public.crm_team_payout_set_status($1, 'pagado')`, [mine[0].id]));
  await assert.rejects(q(U.admin, 'select public.crm_team_payout_add($1, 5, $2, true)', [U.c1.id, 'x']), /NOT_PAYABLE/);
});

test('comisión: al pasar un pago a pagado, el vendedor dueño del deal recibe el 10% por pagar, una sola vez', async () => {
  const { U, q, db } = await world();
  const deal = async (who) => (await db.query('insert into deals (user_id, title, value) values ($1, $2, 1) returning id', [who.id, 'D'])).rows[0].id;
  const pay = async (dealId, amt) => (await db.query("insert into payments (user_id, amount, status, description, deal_id) values ($1, $2, 'pending', $3, $4) returning id", [U.c1.id, amt, 'Pago 1 de 3 — Luna', dealId])).rows[0].id;
  const d1 = await deal(U.v1); const dAdmin = await deal(U.admin);
  const p1 = await pay(d1, 25000); const pa = await pay(dAdmin, 25000);
  await db.query("update payments set status = 'paid' where id = $1", [p1]);
  await db.query("update payments set status = 'paid' where id = $1", [pa]);
  await db.query("update payments set status = 'pending' where id = $1", [p1]);
  await db.query("update payments set status = 'paid' where id = $1", [p1]);       // segunda vez: no duplica
  const mine = (await q(U.v1, 'select public.crm_team_payouts_list() as l')).rows[0].l;
  assert.equal(mine.length, 1);
  assert.deepEqual([mine[0].amount, mine[0].status], [2500, 'por_pagar']);
  assert.match(mine[0].concept, /^Comisión 10% — Pago 1 de 3/);
  assert.equal((await q(U.v2, 'select public.crm_team_payouts_list() as l')).rows[0].l.length, 0);
  assert.equal((await q(U.admin, 'select public.crm_team_payouts_list() as l')).rows[0].l.length, 1);   // el deal del admin no generó comisión
});
