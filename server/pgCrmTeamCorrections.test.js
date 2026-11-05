import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Corregir errores», bloque 3 (equipo), 2026-11-05: la migración 20240143 contra un Postgres real.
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
  '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix', '20240131000000_crm_charges', '20240136000000_crm_proposals',
  '20240139000000_crm_transfers', '20240140000000_crm_invoice', '20240142000000_crm_client_corrections', '20240143000000_crm_team_corrections'];

async function world({ scheme = 'contado', total = 1000, client = true } = {}) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    dev: await u('d@nebustudio.com', 'dev'), c1: await u('c1@gmail.com', 'cliente'), c2: await u('c2@gmail.com', 'cliente') };
  await db.exec(['begin;', ...CHAIN.map(mig), 'commit;'].join(String.fromCharCode(10)));
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, 'Sitio Luna', 0, $2) returning id`, [U.v1.id, client ? U.c1.id : null])).rows[0].id;
  if (scheme) await db.query(`insert into crm_proposals (deal_id, won_scheme, won_price, won_total) values ($1, $2, 'promo', $3)`, [deal, scheme, total]);
  await db.query(`update deals set stage = 'closed_won', closed_at = now() where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev.id, U.admin.id]);
  const charges = async () => (await db.query('select * from crm_charges where group_id = $1 order by due_date, amount', [gid])).rows;
  return { db, U, q, gid, charges };
}
const forbidden = (p) => assert.rejects(p, /FORBIDDEN/);
const notice = async (w) => (await w.db.query(`select body, deleted_at from crm_group_messages where kind = 'system' and body like 'Update de%' or deleted_at is not null order by created_at desc`)).rows;

const post = async (w, body = 'Portada lista') => (await w.q(w.U.dev, 'insert into crm_project_updates (group_id, author_id, body) values ($1, $2, $3) returning id', [w.gid, w.U.dev.id, body])).rows[0].id;

test('avance: el autor lo edita (queda editado) y el aviso del chat se reescribe; los demás no pueden, el admin sí', async () => {
  const w = await world();
  const id = await post(w);
  const r = await w.q(w.U.dev, `update crm_project_updates set body = 'Portada y menú listos' where id = $1 returning body, edited_at`, [id]);
  assert.equal(r.rows[0].body, 'Portada y menú listos');
  assert.ok(r.rows[0].edited_at);
  assert.ok((await notice(w)).some((n) => n.body.endsWith(': Portada y menú listos')));
  assert.equal((await notice(w)).some((n) => n.body.endsWith(': Portada lista')), false);
  for (const who of [w.U.v1, w.U.c1, w.U.c2]) assert.equal((await w.q(who, `update crm_project_updates set body = 'x' where id = $1 returning id`, [id])).rows.length, 0, who.email);
  assert.equal((await w.q(w.U.admin, `update crm_project_updates set body = 'Corrige admin' where id = $1 returning id`, [id])).rows.length, 1);
  // no se puede mover a otro autor
  await w.q(w.U.dev, `update crm_project_updates set author_id = $2 where id = $1`, [id, w.U.admin.id]);
  assert.equal((await w.db.query('select author_id from crm_project_updates where id = $1', [id])).rows[0].author_id, w.U.dev.id);
});

test('avance: borrarlo lo quita del cliente y deja el aviso del chat como eliminado; el cliente no puede', async () => {
  const w = await world();
  const id = await post(w);
  assert.equal((await w.q(w.U.c1, 'select id from crm_project_updates')).rows.length, 1);
  assert.equal((await w.q(w.U.c1, 'delete from crm_project_updates where id = $1 returning id', [id])).rows.length, 0);
  assert.equal((await w.q(w.U.dev, 'delete from crm_project_updates where id = $1 returning id', [id])).rows.length, 1);
  assert.equal((await w.q(w.U.c1, 'select id from crm_project_updates')).rows.length, 0);
  const gone = (await w.db.query(`select body from crm_group_messages where deleted_at is not null`)).rows;
  assert.deepEqual(gone.map((g) => g.body), ['—']);
});

test('mensajes: cada quien borra los suyos (queda eliminado); no los ajenos, no los del sistema; el admin cualquiera', async () => {
  const w = await world();
  const mine = (await w.q(w.U.dev, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'Hola') returning id`, [w.gid, w.U.dev.id])).rows[0].id;
  const other = (await w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'Del vendedor') returning id`, [w.gid, w.U.v1.id])).rows[0].id;
  await forbidden(w.q(w.U.dev, 'select public.crm_message_delete($1)', [other]));
  await forbidden(w.q(w.U.c1, 'select public.crm_message_delete($1)', [mine]));
  await w.q(w.U.dev, 'select public.crm_message_delete($1)', [mine]);
  const row = (await w.db.query('select body, deleted_at from crm_group_messages where id = $1', [mine])).rows[0];
  assert.deepEqual([row.body, !!row.deleted_at], ['—', true]);
  await w.q(w.U.admin, 'select public.crm_message_delete($1)', [other]);
  const sys = (await w.db.query(`select id from crm_group_messages where kind = 'system' limit 1`)).rows[0];
  if (sys) await assert.rejects(w.q(w.U.admin, 'select public.crm_message_delete($1)', [sys.id]), /NOT_DELETABLE/);
});
