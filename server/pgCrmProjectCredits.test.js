import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM Créditos por proyecto, paso 1 (2026-11-02): la migración 20240127 contra un Postgres real, encadenada después de la 16.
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
create table forge_projects (id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz not null default now());
create table forge_credit_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, project_id uuid, type text not null, description text,
  amount_credits integer not null default 0, tokens_input integer, tokens_output integer, cost_usd numeric, created_at timestamptz not null default now());
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name ?? email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin', 'Ana'), admin2: await u('a2@nebustudio.com', 'admin', 'Beto'), dev1: await u('d1@nebustudio.com', 'dev', 'Dani'),
    dev2: await u('d2@nebustudio.com', 'dev', 'Dora'), v1: await u('v@nebustudio.com', 'vendedor'), c1: await u('c@gmail.com', 'cliente') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240127000000_crm_project_credits')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const A = (await db.query(`insert into forge_projects (name) values ('proyecto-a') returning id`)).rows[0].id;
  const B = (await db.query(`insert into forge_projects (name) values ('proyecto-b') returning id`)).rows[0].id;
  const grant = async (who, project, dev, delta) => (await q(who, 'select * from crm_grant_project_credits($1, $2, $3)', [project, dev.id, delta])).rows[0];
  const deduct = async (dev, project, amount, cost = 0.01) => (await db.query('select * from deduct_project_credits($1, $2, $3, $4, 100, 200, $5)', [dev.id, project, amount, 'edit', cost])).rows[0];
  const row = async (project, dev) => (await db.query('select granted, balance from crm_project_credits where project_id = $1 and developer_id = $2', [project, dev.id])).rows[0];
  return { db, U, q, A, B, grant, deduct, row };
}

test('C1 el admin otorga: queda el saldo, el registro de quién y cuánto, y el desarrollador recibe aviso', async () => {
  const w = await world();
  const r = await w.grant(w.U.admin, w.A, w.U.dev1, 3000);
  assert.deepEqual([r.granted, r.balance], [3000, 3000]);
  await w.grant(w.U.admin, w.A, w.U.dev1, 500);
  assert.deepEqual(await w.row(w.A, w.U.dev1), { granted: 3500, balance: 3500 });
  const log = (await w.db.query('select delta, granted_by from crm_credit_grants order by created_at')).rows;
  assert.deepEqual(log.map((x) => x.delta), [3000, 500]);
  assert.equal(log[0].granted_by, w.U.admin.id);
  const n = (await w.db.query(`select user_id, body, payload->>'project_id' pid from notifications where type = 'credits_granted' order by created_at`)).rows;
  assert.equal(n.length, 2);
  assert.deepEqual([n[0].user_id, n[0].body, n[0].pid], [w.U.dev1.id, 'proyecto-a: +30.0 créditos', w.A]);
});

test('C2 quitar nunca baja de cero ni de lo ya gastado; quitar sin saldo no hace nada; sólo el admin y sólo a un dev', async () => {
  const w = await world();
  await w.grant(w.U.admin, w.A, w.U.dev1, 1000);
  await w.deduct(w.U.dev1, w.A, 400);
  const r = await w.grant(w.U.admin, w.A, w.U.dev1, -9999);          // sólo se puede quitar lo que queda (600)
  assert.deepEqual([r.granted, r.balance], [400, 0]);
  const again = await w.grant(w.U.admin, w.A, w.U.dev1, -50);
  assert.deepEqual([again.granted, again.balance], [400, 0]);
  assert.deepEqual((await w.db.query('select delta from crm_credit_grants order by created_at')).rows.map((x) => x.delta), [1000, -600]);
  for (const who of [w.U.dev1, w.U.v1, w.U.c1]) await assert.rejects(w.grant(who, w.A, w.U.dev1, 100), who.email);
  await assert.rejects(w.grant(w.U.admin, w.A, w.U.v1, 100));        // el destino no es dev
  await assert.rejects(w.grant(w.U.admin, w.A, w.U.dev1, 0));
});

test('C3 descuento: cobra completo si alcanza; el registro lleva el proyecto, el costo real y la cartera personal ni se toca', async () => {
  const w = await world();
  await w.grant(w.U.admin, w.A, w.U.dev1, 1000);
  const r = await w.deduct(w.U.dev1, w.A, 300, 0.25);
  assert.deepEqual([r.success, r.new_balance, r.partial, r.charged], [true, 700, false, 300]);
  const tx = (await w.db.query('select user_id, project_id, type, description, amount_credits, tokens_input, tokens_output, cost_usd from forge_credit_transactions')).rows;
  assert.equal(tx.length, 1);
  assert.deepEqual([tx[0].user_id, tx[0].project_id, tx[0].type, tx[0].description, tx[0].amount_credits, Number(tx[0].cost_usd)], [w.U.dev1.id, w.A, 'deduction', 'edit', -300, 0.25]);
  assert.deepEqual(await w.row(w.A, w.U.dev1), { granted: 1000, balance: 700 });
});

test('C4 si no alcanza pero queda algo, drena a cero y registra el costo real COMPLETO; con cero ya no cobra', async () => {
  const w = await world();
  await w.grant(w.U.admin, w.A, w.U.dev1, 200);
  const r = await w.deduct(w.U.dev1, w.A, 500, 0.9);
  assert.deepEqual([r.success, r.new_balance, r.partial, r.charged], [true, 0, true, 200]);
  const tx = (await w.db.query('select amount_credits, cost_usd from forge_credit_transactions')).rows;
  assert.deepEqual([tx.length, tx[0].amount_credits, Number(tx[0].cost_usd)], [1, -200, 0.9]);
  const none = await w.deduct(w.U.dev1, w.A, 50);
  assert.deepEqual([none.success, none.new_balance, none.partial, none.charged], [false, 0, false, 0]);
  assert.equal((await w.db.query('select count(*)::int n from forge_credit_transactions')).rows[0].n, 1);
});

test('C5 sin fila (otro proyecto, otro dev) o sin proyecto: no cobra y no crea nada; cobrar 0 es éxito sin movimiento', async () => {
  const w = await world();
  await w.grant(w.U.admin, w.A, w.U.dev1, 1000);
  for (const [dev, project] of [[w.U.dev1, w.B], [w.U.dev2, w.A]]) {
    const r = await w.deduct(dev, project, 100);
    assert.deepEqual([r.success, r.new_balance], [false, 0]);
  }
  const noProject = (await w.db.query('select * from deduct_project_credits($1, null, 100)', [w.U.dev1.id])).rows[0];
  assert.equal(noProject.success, false);
  const zero = await w.deduct(w.U.dev1, w.A, 0);
  assert.deepEqual([zero.success, zero.new_balance], [true, 1000]);
  assert.equal((await w.db.query('select count(*)::int n from forge_credit_transactions')).rows[0].n, 0);
  await assert.rejects(w.db.query('select * from deduct_project_credits($1, $2, -5)', [w.U.dev1.id, w.A]));
});

test('C6 muchos cobros seguidos nunca gastan más de lo otorgado y el saldo jamás queda negativo', async () => {
  const w = await world();
  await w.grant(w.U.admin, w.A, w.U.dev1, 1000);
  let charged = 0;
  for (let i = 0; i < 12; i++) {
    const r = await w.deduct(w.U.dev1, w.A, 130);
    if (r.success) charged += r.partial ? 1000 - charged : 130;
  }
  assert.equal(charged, 1000);
  assert.deepEqual(await w.row(w.A, w.U.dev1), { granted: 1000, balance: 0 });
  const sum = (await w.db.query('select -sum(amount_credits)::int s from forge_credit_transactions')).rows[0].s;
  assert.equal(sum, 1000);
  await assert.rejects(w.db.query('update crm_project_credits set balance = -1'));
});

test('C7 seguridad: nadie edita el saldo a mano; cada dev ve sólo lo suyo; el servidor es el único que descuenta', async () => {
  const w = await world();
  await w.grant(w.U.admin, w.A, w.U.dev1, 1000);
  await w.grant(w.U.admin, w.A, w.U.dev2, 500);
  assert.deepEqual((await w.q(w.U.dev1, 'select balance from crm_project_credits')).rows.map((x) => x.balance), [1000]);
  assert.deepEqual((await w.q(w.U.dev2, 'select balance from crm_project_credits')).rows.map((x) => x.balance), [500]);
  assert.equal((await w.q(w.U.admin, 'select * from crm_project_credits')).rows.length, 2);
  for (const who of [w.U.v1, w.U.c1]) assert.equal((await w.q(who, 'select * from crm_project_credits')).rows.length, 0, who.email);
  assert.equal((await w.q(w.U.dev1, 'update crm_project_credits set balance = 999999, granted = 999999 returning 1')).rows.length, 0);
  await assert.rejects(w.q(w.U.dev1, 'insert into crm_project_credits (project_id, developer_id, granted, balance) values ($1, $2, 99999, 99999)', [w.B, w.U.dev1.id]));
  await assert.rejects(w.q(w.U.admin, 'insert into crm_project_credits (project_id, developer_id, granted, balance) values ($1, $2, 99999, 99999)', [w.B, w.U.dev1.id]));
  await assert.rejects(w.q(w.U.dev1, 'select * from deduct_project_credits($1, $2, 10)', [w.U.dev1.id, w.A]));
  assert.equal((await w.q(w.U.dev1, 'select * from crm_credit_grants')).rows.length, 0);
});

test('C8 peticiones: el dev pide, los admins reciben aviso, una sola pendiente a la vez, y al otorgar se marca atendida', async () => {
  const w = await world();
  await w.q(w.U.dev1, 'select crm_request_project_credits($1, $2)', [w.A, 'Me falta para el login']);
  await w.q(w.U.dev1, 'select crm_request_project_credits($1, $2)', [w.A, 'otra vez']);
  assert.equal((await w.db.query(`select count(*)::int n from crm_credit_requests where status = 'pending'`)).rows[0].n, 1);
  const notes = (await w.db.query(`select user_id, body from notifications where type = 'credits_request'`)).rows;
  assert.deepEqual(notes.map((x) => x.user_id).sort(), [w.U.admin.id, w.U.admin2.id].sort());
  assert.match(notes[0].body, /Dani pide créditos para proyecto-a/);
  for (const who of [w.U.v1, w.U.c1, w.U.admin]) await assert.rejects(w.q(who, 'select crm_request_project_credits($1)', [w.A]), who.email);
  assert.equal((await w.q(w.U.dev2, 'select * from crm_credit_requests')).rows.length, 0);
  assert.equal((await w.q(w.U.dev1, 'select * from crm_credit_requests')).rows.length, 1);
  await w.grant(w.U.admin, w.A, w.U.dev1, 500);
  assert.equal((await w.db.query(`select status from crm_credit_requests`)).rows[0].status, 'done');
  await w.q(w.U.dev1, 'select crm_request_project_credits($1)', [w.A]);        // ya atendida: se puede volver a pedir
  assert.equal((await w.db.query(`select count(*)::int n from crm_credit_requests`)).rows[0].n, 2);
});

test('C9 la vista del admin junta saldos, pendientes, desarrolladores y proyectos; los demás no la leen', async () => {
  const w = await world();
  await w.grant(w.U.admin, w.A, w.U.dev1, 1000);
  await w.deduct(w.U.dev1, w.A, 250);
  await w.q(w.U.dev2, 'select crm_request_project_credits($1)', [w.B]);
  const o = (await w.q(w.U.admin, 'select crm_credits_overview() o')).rows[0].o;
  assert.deepEqual([o.rows.length, o.rows[0].project_name, o.rows[0].developer_name, o.rows[0].granted, o.rows[0].balance, o.rows[0].used], [1, 'proyecto-a', 'Dani', 1000, 750, 250]);
  assert.deepEqual([o.requests.length, o.requests[0].project_name, o.requests[0].developer_name], [1, 'proyecto-b', 'Dora']);
  assert.deepEqual(o.developers.map((d) => d.name).sort(), ['Dani', 'Dora']);
  assert.deepEqual(o.projects.map((p) => p.name).sort(), ['proyecto-a', 'proyecto-b']);
  for (const who of [w.U.dev1, w.U.v1, w.U.c1]) await assert.rejects(w.q(who, 'select crm_credits_overview()'), who.email);
});
