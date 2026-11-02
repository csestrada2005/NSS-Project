import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 7c-F2 (2026-11-02): la migración 20240125 contra un Postgres real, encadenada después de la 16, 17, 19, 21, 22 y 24.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel', '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix'];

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
  status text not null default 'draft', created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, amount numeric not null, status text not null,
  description text, invoice_number text, due_date date, created_at timestamptz not null default now());
alter table payments enable row level security;
create policy "payments: own" on payments for select using (auth.uid() = user_id);
create table forge_projects (id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz not null default now());
create table forge_credit_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, project_id uuid, type text not null, amount_credits integer not null default 0, cost_usd numeric, created_at timestamptz not null default now());
alter table forge_credit_transactions enable row level security;
create policy "tx: own" on forge_credit_transactions for select using (auth.uid() = user_id);
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name ?? email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v@nebustudio.com', 'vendedor', 'Vera'),
    mkt: await u('m@nebustudio.com', 'marketing'), dev: await u('d@nebustudio.com', 'dev'), soc: await u('s@nebustudio.com', 'socio'), c1: await u('c@gmail.com', 'cliente') };
  await db.exec(`begin;\n${CHAIN.map(mig).join('\n')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const deal = (await db.query(`insert into deals (user_id, title, value) values ($1, 'Sitio Luna', 25000) returning id`, [U.v1.id])).rows[0].id;
  await db.query(`update deals set stage = 'closed_won', monthly_amount = 2500 where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  const forgeId = (await db.query(`insert into forge_projects (name) values ('luna-web') returning id`)).rows[0].id;
  const projects = async (who) => (await q(who, 'select crm_finance_projects() p')).rows[0].p;
  return { db, U, q, gid, forgeId, projects };
}

test('R1 el proyecto junta cobrado, créditos de Forge (spend + admin_usage), gastos extra, vendedor y mensualidad', async () => {
  const w = await world();
  await w.q(w.U.admin, 'insert into crm_project_links (group_id, forge_project_id) values ($1, $2)', [w.gid, w.forgeId]);
  const pay = async (amount, status) => (await w.db.query('insert into payments (user_id, amount, status) values ($1, $2, $3) returning id', [w.U.v1.id, amount, status])).rows[0].id;
  const p1 = await pay(10000, 'paid'); const p2 = await pay(500, 'pending'); await pay(7000, 'paid');       // el último queda sin proyecto
  for (const id of [p1, p2]) await w.q(w.U.fin, 'insert into crm_payment_links (payment_id, group_id) values ($1, $2)', [id, w.gid]);
  await w.db.query(`insert into forge_credit_transactions (project_id, type, amount_credits, cost_usd) values ($1, 'deduction', -200, 1.0), ($1, 'spend', -100, 0.5), ($1, 'admin_usage', 0, 0.5), ($1, 'purchase', 5000, null)`, [w.forgeId]);
  await w.q(w.U.fin, `insert into crm_project_costs (group_id, concept, amount) values ($1, 'Dominio', 400), ($1, 'Freelancer', 1600)`, [w.gid]);
  const [p] = await w.projects(w.U.fin);
  assert.deepEqual([p.name, p.seller, Number(p.monthly_amount), Number(p.collected), Number(p.credits_usd), Number(p.credits_units), Number(p.extras), p.forge_project_id],
    ['Sitio Luna', 'Vera', 2500, 10000, 2, 300, 2000, w.forgeId]);   // el pendiente y la compra de créditos no cuentan
});

test('R2 si el dev ya publicó para el cliente, esa liga también vale; la del admin gana si hay las dos', async () => {
  const w = await world();
  await w.db.query(`insert into crm_client_previews (group_id, forge_project_id, html, published_by) values ($1, $2, '<html/>', $3)`, [w.gid, w.forgeId, w.U.dev.id]);
  await w.db.query(`insert into forge_credit_transactions (project_id, type, amount_credits, cost_usd) values ($1, 'deduction', -100, 3)`, [w.forgeId]);
  assert.equal(Number((await w.projects(w.U.admin))[0].credits_usd), 3);
  const other = (await w.db.query(`insert into forge_projects (name) values ('otro') returning id`)).rows[0].id;
  await w.db.query(`insert into forge_credit_transactions (project_id, type, amount_credits, cost_usd) values ($1, 'deduction', -100, 9)`, [other]);
  await w.q(w.U.admin, 'insert into crm_project_links (group_id, forge_project_id) values ($1, $2)', [w.gid, other]);
  assert.equal(Number((await w.projects(w.U.admin))[0].credits_usd), 9);
});

test('R3 proyecto sin liga a Wyrd: créditos en cero y forge_project_id vacío (no truena)', async () => {
  const w = await world();
  const [p] = await w.projects(w.U.fin);
  assert.deepEqual([p.forge_project_id, Number(p.credits_usd), Number(p.collected), Number(p.extras)], [null, 0, 0, 0]);
});

test('R4 pagos sin proyecto: sólo los pagados y aún no asignados; proyectos de Wyrd para ligar', async () => {
  const w = await world();
  const pid = (await w.db.query(`insert into payments (user_id, amount, status, description) values ($1, 700, 'paid', 'Suelto') returning id`, [w.U.v1.id])).rows[0].id;
  await w.db.query(`insert into payments (user_id, amount, status) values ($1, 100, 'pending')`, [w.U.v1.id]);
  const assigned = (await w.db.query(`insert into payments (user_id, amount, status) values ($1, 300, 'paid') returning id`, [w.U.v1.id])).rows[0].id;
  await w.q(w.U.fin, 'insert into crm_payment_links (payment_id, group_id) values ($1, $2)', [assigned, w.gid]);
  const rows = (await w.q(w.U.fin, 'select crm_finance_unlinked_payments() p')).rows[0].p;
  assert.deepEqual(rows.map((r) => r.id), [pid]);
  const fp = (await w.q(w.U.fin, 'select crm_finance_forge_projects() p')).rows[0].p;
  assert.deepEqual(fp.map((r) => r.name), ['luna-web']);
});

test('R5 un proyecto de Wyrd sólo se liga a un proyecto; ajustes con un solo renglón y límites', async () => {
  const w = await world();
  await w.q(w.U.admin, 'insert into crm_project_links (group_id, forge_project_id) values ($1, $2)', [w.gid, w.forgeId]);
  const deal2 = (await w.db.query(`insert into deals (user_id, title, value) values ($1, 'Otro', 100) returning id`, [w.U.v1.id])).rows[0].id;
  await w.db.query(`update deals set stage = 'closed_won' where id = $1`, [deal2]);
  const gid2 = (await w.db.query('select id from crm_groups where deal_id = $1', [deal2])).rows[0].id;
  await assert.rejects(w.q(w.U.admin, 'insert into crm_project_links (group_id, forge_project_id) values ($1, $2)', [gid2, w.forgeId]));
  const s = (await w.q(w.U.fin, 'select usd_mxn, alert_pct from crm_finance_settings')).rows;
  assert.deepEqual([s.length, Number(s[0].usd_mxn), s[0].alert_pct], [1, 18, 30]);
  await w.q(w.U.fin, 'update crm_finance_settings set usd_mxn = 17.5, alert_pct = 40');
  await assert.rejects(w.q(w.U.fin, 'update crm_finance_settings set usd_mxn = 0'));
  await assert.rejects(w.q(w.U.fin, 'update crm_finance_settings set alert_pct = 101'));
  await assert.rejects(w.db.query('insert into crm_finance_settings (id) values (false)'));
});

test('R6 los demás roles: ni funciones ni tablas', async () => {
  const w = await world();
  for (const who of [w.U.v1, w.U.mkt, w.U.dev, w.U.soc, w.U.c1]) {
    await assert.rejects(w.projects(who), who.email);
    await assert.rejects(w.q(who, 'select crm_finance_unlinked_payments()'), who.email);
    await assert.rejects(w.q(who, 'select crm_finance_forge_projects()'), who.email);
    for (const t of ['crm_finance_settings', 'crm_project_links', 'crm_payment_links', 'crm_project_costs']) assert.equal((await w.q(who, `select * from ${t}`)).rows.length, 0, `${who.email} ${t}`);
    await assert.rejects(w.q(who, `insert into crm_project_costs (group_id, concept, amount) values ($1, 'x', 1)`, [w.gid]), who.email);
  }
});
