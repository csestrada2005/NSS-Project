import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 7c-F1 (2026-11-02): la migración 20240124 contra un Postgres real, encadenada después de la 16 y la 17.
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
  status text not null default 'draft', created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, amount numeric not null, status text not null,
  description text, invoice_number text, due_date date, created_at timestamptz not null default now());
alter table payments enable row level security;
create policy "payments: own" on payments for select using (auth.uid() = user_id);
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v@nebustudio.com', 'vendedor'),
    mkt: await u('m@nebustudio.com', 'marketing'), dev: await u('d@nebustudio.com', 'dev'), soc: await u('s@nebustudio.com', 'socio'), c1: await u('c@gmail.com', 'cliente') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240117000000_crm_deals')}\n${mig('20240124000000_crm_finance')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const pay = (amount, status, created, due = null) => db.query('insert into payments (user_id, amount, status, created_at, due_date) values ($1, $2, $3, $4, $5)', [U.v1.id, amount, status, created, due]);
  const overview = async (who) => (await q(who, `select crm_finance_overview('2026-09-01', '2026-11-01') o`)).rows[0].o;
  return { db, U, q, pay, overview };
}

test('F1 admin y finanzas leen el resumen: cobrado por mes, por cobrar y mensualidades', async () => {
  const w = await world();
  await w.pay(1000, 'paid', '2026-09-10');
  await w.pay(500, 'paid', '2026-09-20');
  await w.pay(2000, 'paid', '2026-10-05');
  await w.pay(300, 'pending', '2026-10-06', '2026-11-15');
  await w.pay(700, 'overdue', '2026-08-01', '2026-09-01');
  await w.pay(9999, 'paid', '2026-07-01');                      // fuera del rango pedido
  const d = await w.db.query(`insert into deals (user_id, title, value, stage) values ($1, 'Luna', 25000, 'proposal') returning id`, [w.U.v1.id]);
  await w.db.query(`update deals set stage = 'closed_won', monthly_amount = 2500 where id = $1`, [d.rows[0].id]);
  for (const who of [w.U.admin, w.U.fin]) {
    const o = await w.overview(who);
    assert.deepEqual(o.income_by_month.map((r) => [r.month, Number(r.paid)]), [['2026-09-01', 1500], ['2026-10-01', 2000]], who.email);
    assert.deepEqual([Number(o.pending_total), Number(o.overdue_total), Number(o.mrr)], [300, 700, 2500]);
    assert.equal(o.receivables.length, 2);
    assert.equal(o.receivables[0].status, 'overdue');          // el más antiguo por vencimiento primero
  }
});

test('F2 los demás roles no pueden pedir el resumen', async () => {
  const w = await world();
  for (const who of [w.U.v1, w.U.mkt, w.U.dev, w.U.soc, w.U.c1]) await assert.rejects(w.overview(who), who.email);
});

test('F3 costos: admin y finanzas leen y escriben; los demás ni ven ni escriben', async () => {
  const w = await world();
  const ins = (who, kind, extra = [null]) => w.q(who, `insert into crm_costs (kind, name, amount, start_month, end_month) values ($1, 'Hosting', 500, '2026-10-01', $2)`, [kind, ...extra]);
  await ins(w.U.fin, 'fijo');
  await ins(w.U.admin, 'variable');
  assert.equal((await w.q(w.U.fin, 'select * from crm_costs')).rows.length, 2);
  assert.equal((await w.q(w.U.admin, 'select created_by from crm_costs limit 1')).rows[0].created_by !== null, true);
  for (const who of [w.U.v1, w.U.mkt, w.U.dev, w.U.soc, w.U.c1]) {
    assert.equal((await w.q(who, 'select * from crm_costs')).rows.length, 0, who.email);
    await assert.rejects(ins(who, 'fijo'), who.email);
  }
  assert.equal((await w.q(w.U.v1, `update crm_costs set amount = 1 returning 1`)).rows.length, 0);
  assert.equal((await w.q(w.U.v1, `delete from crm_costs returning 1`)).rows.length, 0);
});

test('F4 reglas de un costo: monto positivo, mes con día 1, variable sin fin, fin no antes del inicio, origen válido', async () => {
  const w = await world();
  const ins = (kind, amount, start, end = null, source = 'manual') => w.q(w.U.admin, `insert into crm_costs (kind, name, amount, start_month, end_month, source) values ($1, 'X', $2, $3, $4, $5)`, [kind, amount, start, end, source]);
  await assert.rejects(ins('fijo', 0, '2026-10-01'));
  await assert.rejects(ins('fijo', -5, '2026-10-01'));
  await assert.rejects(ins('fijo', 5, '2026-10-15'));
  await assert.rejects(ins('variable', 5, '2026-10-01', '2026-11-01'));
  await assert.rejects(ins('fijo', 5, '2026-10-01', '2026-09-01'));
  await assert.rejects(ins('fijo', 5, '2026-10-01', null, 'banco'));
  await ins('fijo', 5, '2026-10-01', '2026-12-01', 'tarjeta');
});
