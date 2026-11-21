import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM CN4 (2026-11-21): la migración 20240159 (carpetas del admin, «Qué me toca» y Reglas de Wyrd) contra un Postgres real, encadenada tras las anteriores.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');

const BEFORE = `
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema storage to authenticated;
grant select, insert on storage.objects to authenticated;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
create table profiles (id uuid primary key references auth.users(id), email text, full_name text, role text, created_at timestamptz not null default now());
alter table profiles enable row level security;
create policy "profiles: own read" on profiles for select using (auth.uid() = id);
create table contacts (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), name text not null, email text, phone text, type text, status text, created_at timestamptz not null default now());
create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, type text not null, title text not null, body text, payload jsonb, read boolean not null default false, created_at timestamptz not null default now());
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, recipient_profile_id uuid, deal_id uuid, amount numeric not null, status text not null,
  description text, invoice_number text, due_date date, created_at timestamptz not null default now());
alter table payments enable row level security;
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
  '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix', '20240131000000_crm_charges', '20240136000000_crm_proposals', '20240137000000_crm_plan',
  '20240139000000_crm_transfers', '20240140000000_crm_invoice', '20240142000000_crm_client_corrections', '20240143000000_crm_team_corrections', '20240158000000_crm_group_chat', '20240159000000_crm_folders_dev_panel'];

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    d1: await u('d1@nebustudio.com', 'dev'), d2: await u('d2@nebustudio.com', 'dev'), c1: await u('c1@gmail.com', 'cliente') };
  await db.exec(['begin;', ...CHAIN.map(mig), 'commit;'].join(String.fromCharCode(10)));
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const won = async (owner, title, client = null) => {
    const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, $2, 0, $3) returning id`, [owner.id, title, client?.id ?? null])).rows[0].id;
    await db.query(`update deals set stage = 'closed_won', closed_at = now() where id = $1`, [deal]);
    return (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  };
  const g1 = await won(U.v1, 'Alfa', U.c1), g2 = await won(U.v2, 'Beta'), g3 = await won(U.v2, 'Gamma');
  const addDev = (g, who) => db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [g, who.id, U.admin.id]);
  await addDev(g1, U.d1); await addDev(g2, U.d2);
  const folders = async () => (await q(U.admin, 'select public.crm_admin_folders() r')).rows[0].r;
  const today = async (who) => (await q(who, 'select public.crm_dev_today() r')).rows[0].r;
  const row = (rows, g) => rows.find((r) => r.group_id === g);
  return { db, U, q, g1, g2, g3, folders, today, row };
}

test('carpetas: cada proyecto con su vendedor, desarrolladores, mes del plan, pedidos abiertos, cobros pendientes y créditos; sin desarrollador = lista vacía', async () => {
  const w = await world();
  const t0 = new Date(Date.now() - 3 * 86400000).toISOString();
  await w.db.query(`insert into crm_change_requests (group_id, author_id, body, created_at) values ($1, $2, 'Cambia el logo', $3), ($1, $2, 'Otro botón', $3)`, [w.g1, w.U.c1.id, t0]);
  const pay = (await w.db.query(`insert into payments (user_id, amount, status, description) values ($1, 500, 'pending', 'Anticipo') returning id`, [w.U.v1.id])).rows[0].id;
  await w.db.query(`insert into crm_charges (payment_id, group_id, kind, concept, amount, status) values ($1, $2, 'unico', 'Anticipo', 500, 'pending')`, [pay, w.g1]);
  const fp = (await w.db.query(`insert into forge_projects (user_id, name) values ($1, 'Alfa') returning id`, [w.U.d1.id])).rows[0].id;
  await w.db.query('insert into crm_project_links (group_id, forge_project_id) values ($1, $2)', [w.g1, fp]);
  await w.db.query(`insert into forge_credit_transactions (project_id, type, amount_credits) values ($1, 'deduction', -300), ($1, 'spend', -150), ($1, 'refund', 999)`, [fp]);
  const f = await w.folders();
  assert.equal(f.length, 3);
  const a = w.row(f, w.g1);
  assert.deepEqual([a.name, a.seller.id, a.developers.map((d) => d.id), a.plan_month, a.open_requests, a.pending_charges, Number(a.pending_amount), Number(a.credits_units), a.last_update_at],
    ['Alfa', w.U.v1.id, [w.U.d1.id], 1, 2, 1, 500, 450, null]);
  const c = w.row(f, w.g3);
  assert.deepEqual([c.developers, c.seller.id, c.open_requests, c.pending_charges, Number(c.credits_units)], [[], w.U.v2.id, 0, 0, 0]);
  // el dev publica un aviso: los pedidos anteriores dejan de estar abiertos y aparece la fecha del último aviso
  await w.q(w.U.d1, `insert into crm_project_updates (group_id, author_id, body) values ($1, $2, 'Logo listo')`, [w.g1, w.U.d1.id]);
  const a2 = w.row(await w.folders(), w.g1);
  assert.equal(a2.open_requests, 0);
  assert.ok(a2.last_update_at);
});

test('carpetas: sólo el admin; vendedor, desarrollador y cliente reciben FORBIDDEN', async () => {
  const w = await world();
  for (const who of [w.U.v1, w.U.d1, w.U.c1]) await assert.rejects(w.q(who, 'select public.crm_admin_folders()'), /FORBIDDEN/);
});

test('«Qué me toca»: cada desarrollador ve SÓLO sus proyectos; vendedor y cliente no pueden', async () => {
  const w = await world();
  assert.deepEqual((await w.today(w.U.d1)).map((r) => r.group_id), [w.g1]);
  assert.deepEqual((await w.today(w.U.d2)).map((r) => r.group_id), [w.g2]);
  for (const who of [w.U.v1, w.U.c1]) await assert.rejects(w.q(who, 'select public.crm_dev_today()'), /FORBIDDEN/);
  await w.db.query(`insert into crm_change_requests (group_id, author_id, body) values ($1, $2, 'Del proyecto de otro')`, [w.g2, w.U.c1.id]);
  assert.deepEqual((await w.today(w.U.d1))[0].open_requests, []);
});

test('«Qué me toca»: pedidos sin atender, piezas del plan que faltan, horas que quedan y «sin aviso en 7 días» (un proyecto nuevo NO cuenta como vencido)', async () => {
  const w = await world();
  await w.today(w.U.d1);                                                            // crea el plan del grupo
  await w.db.query(`insert into crm_change_requests (group_id, author_id, body, created_at) values ($1, $2, 'Cambia el logo', now() - interval '2 days')`, [w.g1, w.U.c1.id]);
  await w.db.query(`insert into crm_plan_entries (group_id, component, hours, on_date) values ($1, 'mejoras', 3, current_date)`, [w.g1]);
  await w.db.query(`update crm_plan_items set status = 'listo' where group_id = $1 and component = 'capacitacion'`, [w.g1]);
  let r = (await w.today(w.U.d1))[0];
  assert.deepEqual(r.open_requests.map((x) => x.body), ['Cambia el logo']);
  assert.ok(!r.plan_pending.includes('capacitacion') && r.plan_pending.includes('web'));
  assert.equal(Number(r.hours_left), 5);
  assert.equal(r.no_update_7d, false);                                               // proyecto de hoy, sin avisos: no está vencido
  await w.db.query(`update crm_groups set created_at = now() - interval '10 days' where id = $1`, [w.g1]);
  assert.equal((await w.today(w.U.d1))[0].no_update_7d, true);                       // 10 días sin avisar
  await w.q(w.U.d1, `insert into crm_project_updates (group_id, author_id, body) values ($1, $2, 'Avance')`, [w.g1, w.U.d1.id]);
  r = (await w.today(w.U.d1))[0];
  assert.deepEqual([r.no_update_7d, r.open_requests.length], [false, 0]);
});

test('Reglas de Wyrd: empiezan vacías; admin y desarrollador leen; sólo el admin escribe y lo ve el desarrollador', async () => {
  const w = await world();
  const read = (who) => w.q(who, 'select body from crm_wyrd_rules').then((r) => r.rows.map((x) => x.body));
  assert.deepEqual(await read(w.U.d1), ['']);
  assert.deepEqual(await read(w.U.v1), []);          // el vendedor no las ve
  assert.deepEqual(await read(w.U.c1), []);
  await assert.rejects(w.q(w.U.d1, `select public.crm_wyrd_rules_save('mío')`), /FORBIDDEN/);
  await assert.rejects(w.q(w.U.v1, `select public.crm_wyrd_rules_save('mío')`), /FORBIDDEN/);
  await w.q(w.U.admin, `select public.crm_wyrd_rules_save('No se toca el pipeline.')`);
  assert.deepEqual(await read(w.U.d2), ['No se toca el pipeline.']);
  assert.equal((await w.db.query('select updated_by from crm_wyrd_rules')).rows[0].updated_by, w.U.admin.id);
  assert.equal((await w.db.query('select count(*)::int n from crm_wyrd_rules')).rows[0].n, 1);
});
