import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM Cobro con Stripe (2026-11-02): la migración 20240131 contra un Postgres real, encadenada después de la 16, 17, 19 y 22.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel', '20240131000000_crm_charges'];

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
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, recipient_profile_id uuid, deal_id uuid,
  amount numeric not null, status text not null, description text, invoice_number text, due_date date, created_at timestamptz not null default now());
alter table payments enable row level security;
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name ?? email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    dev: await u('d@nebustudio.com', 'dev'), mkt: await u('m@nebustudio.com', 'marketing'), c1: await u('c1@gmail.com', 'cliente'), c2: await u('c2@gmail.com', 'cliente') };
  await db.exec(`begin;\n${CHAIN.map(mig).join('\n')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, 'Sitio Luna', 25000, $2) returning id`, [U.v1.id, U.c1.id])).rows[0].id;
  await db.query(`update deals set stage = 'closed_won' where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  // El servidor escribe con la llave de servidor (sin RLS): aquí, la conexión directa.
  const charge = async (o = {}) => {
    const pay = (await db.query(`insert into payments (user_id, recipient_profile_id, deal_id, amount, status, description) values ($1, $2, $3, $4, 'pending', 'x') returning id`, [U.v1.id, U.c1.id, deal, o.amount ?? 2500])).rows[0].id;
    return db.query(`insert into crm_charges (payment_id, group_id, deal_id, kind, period, concept, amount, status, paid_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [pay, o.group ?? gid, deal, o.kind ?? 'mensualidad', o.period === undefined ? '2026-11-01' : o.period, o.concept ?? 'Mensualidad noviembre', o.amount ?? 2500, o.status ?? 'pending', o.status === 'paid' ? new Date().toISOString() : null]);
  };
  return { db, U, q, gid, charge };
}

test('S1 leen el cobro: admin, finanzas, el equipo del proyecto y su cliente; no otro cliente, ni quien no está en el proyecto', async () => {
  const w = await world();
  await w.charge();
  await w.db.query('insert into crm_group_members (group_id, profile_id) values ($1, $2)', [w.gid, w.U.dev.id]);
  for (const who of [w.U.admin, w.U.fin, w.U.v1, w.U.dev, w.U.c1]) assert.equal((await w.q(who, 'select * from crm_charges')).rows.length, 1, who.email);
  for (const who of [w.U.c2, w.U.v2, w.U.mkt]) assert.equal((await w.q(who, 'select * from crm_charges')).rows.length, 0, who.email);
});

test('S2 nadie escribe cobros desde el navegador, ni siquiera el admin o finanzas', async () => {
  const w = await world();
  await w.charge();
  for (const who of [w.U.admin, w.U.fin, w.U.c1, w.U.v1]) {
    await assert.rejects(w.q(who, `insert into crm_charges (payment_id, group_id, kind, concept, amount) values (gen_random_uuid(), $1, 'unico', 'x', 10)`, [w.gid]), who.email);
    assert.equal((await w.q(who, `update crm_charges set status = 'paid', paid_at = now() returning 1`)).rows.length, 0, who.email);
    assert.equal((await w.q(who, `update crm_charges set amount = 1 returning 1`)).rows.length, 0, who.email);
    assert.equal((await w.q(who, 'delete from crm_charges returning 1')).rows.length, 0, who.email);
  }
});

test('S3 sólo UNA mensualidad por proyecto y mes; los pagos únicos no tienen límite; un mes distinto sí cabe', async () => {
  const w = await world();
  await w.charge();
  await assert.rejects(w.charge({ period: '2026-11-01' }));
  await w.charge({ period: '2026-12-01' });
  await w.charge({ kind: 'unico', period: null, concept: 'Anticipo' });
  await w.charge({ kind: 'unico', period: null, concept: 'Anticipo 2' });
  assert.equal((await w.db.query('select count(*)::int n from crm_charges')).rows[0].n, 4);
});

test('S4 reglas del cobro: mensualidad exige mes (día 1) y el único no lo lleva; monto positivo y con tope; pagado exige fecha de pago', async () => {
  const w = await world();
  await assert.rejects(w.charge({ period: null }));
  await assert.rejects(w.charge({ kind: 'unico', period: '2026-11-01' }));
  await assert.rejects(w.charge({ period: '2026-11-15' }));
  await assert.rejects(w.charge({ amount: 0 }));
  await assert.rejects(w.charge({ amount: 10000001 }));
  await assert.rejects(w.charge({ concept: '' }));
  await assert.rejects(w.db.query(`insert into crm_charges (payment_id, group_id, kind, period, concept, amount, status) select id, $1, 'mensualidad', '2026-10-01', 'x', 1, 'paid' from payments limit 1`, [w.gid]));
  await w.charge({ status: 'paid', period: '2026-10-01' });
});

test('S5 un pago sólo puede tener un cobro; si se borra el pago, se borra el cobro', async () => {
  const w = await world();
  const c = (await w.charge()).rows[0].id;
  const pay = (await w.db.query('select payment_id from crm_charges where id = $1', [c])).rows[0].payment_id;
  await assert.rejects(w.db.query(`insert into crm_charges (payment_id, group_id, kind, concept, amount) values ($1, $2, 'unico', 'dup', 5)`, [pay, w.gid]));
  await w.db.query('delete from payments where id = $1', [pay]);
  assert.equal((await w.db.query('select count(*)::int n from crm_charges')).rows[0].n, 0);
});

test('S6 los avisos de Stripe ya procesados: nadie los lee ni escribe desde el navegador; un mismo aviso no entra dos veces', async () => {
  const w = await world();
  await w.db.query(`insert into crm_stripe_events (event_id, type) values ('evt_1', 'checkout.session.completed')`);
  await assert.rejects(w.db.query(`insert into crm_stripe_events (event_id, type) values ('evt_1', 'x')`));
  for (const who of [w.U.admin, w.U.fin, w.U.c1]) {
    assert.equal((await w.q(who, 'select * from crm_stripe_events')).rows.length, 0, who.email);
    await assert.rejects(w.q(who, `insert into crm_stripe_events (event_id) values ('evt_2')`), who.email);
  }
});
