import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Socio en el panel del cliente» (2026-12-12): la migración 20240176 contra un Postgres real.
// Lo importante: el socio ve lo mismo que el cliente en SU proyecto, nada de otro proyecto, y solo el admin lo agrega.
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
create policy "users_view_own_payments" on payments for select using (auth.uid() = recipient_profile_id);
create table deal_revisions (id uuid primary key default gen_random_uuid(), deal_id uuid, note text);
alter table deal_revisions enable row level security;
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
  '20240137000000_crm_plan', '20240176000000_crm_deal_partners'];

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), dev: await u('d@nebustudio.com', 'dev'),
    c1: await u('c1@gmail.com', 'cliente'), socio: await u('socio@gmail.com', 'cliente'), c2: await u('c2@gmail.com', 'cliente') };
  await db.exec(['begin;', ...CHAIN.map(mig), 'commit;'].join(String.fromCharCode(10)));
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const won = async (title, client) => {
    const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, $2, 0, $3) returning id`, [U.v1.id, title, client.id])).rows[0].id;
    await db.query(`update deals set stage = 'closed_won', closed_at = now() where id = $1`, [deal]);
    const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
    await db.query(`insert into payments (user_id, recipient_profile_id, deal_id, amount, status) values ($1, $2, $3, 500, 'pending')`, [U.v1.id, client.id, deal]);
    await db.query(`insert into deal_revisions (deal_id, note) values ($1, 'propuesta')`, [deal]);
    return { deal, gid };
  };
  const A = await won('Sitio Luna', U.c1);
  const B = await won('Sitio Sol', U.c2);
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [A.gid, U.dev.id, U.admin.id]);
  return { db, U, q, A, B };
}

const sees = async (q, who, A) => ({
  client: (await q(who, 'select public.crm_is_group_client($1) as ok', [A.gid])).rows[0].ok,
  plan: (await q(who, 'select public.crm_plan_get($1) as r', [A.gid])).rows[0].r === null ? null : 'client',   // sin acceso = null
  groups: (await q(who, 'select id from crm_groups where id = $1', [A.gid])).rows.length,
  payments: (await q(who, 'select id from payments where deal_id = $1', [A.deal])).rows.length,
  revisions: (await q(who, 'select id from deal_revisions where deal_id = $1', [A.deal])).rows.length,
});

test('sin agregarlo, el socio no ve nada; agregado, ve lo mismo que el cliente en ESE proyecto', async () => {
  const { db, U, q, A } = await world();
  assert.deepEqual(await sees(q, U.socio, A), { client: false, plan: null, groups: 0, payments: 0, revisions: 0 });
  await q(U.admin, 'insert into crm_deal_partners (deal_id, profile_id, added_by) values ($1, $2, $3)', [A.deal, U.socio.id, U.admin.id]);
  assert.deepEqual(await sees(q, U.socio, A), { client: true, plan: 'client', groups: 1, payments: 1, revisions: 1 });
  // El cliente principal sigue igual (su propuesta la da la política vieja; aquí no existe, por eso 0).
  const c1 = await sees(q, U.c1, A);
  assert.deepEqual([c1.client, c1.plan, c1.groups, c1.payments], [true, 'client', 1, 1]);
  // Puede pedir un cambio como el cliente.
  await q(U.socio, 'insert into crm_change_requests (group_id, author_id, body) values ($1, $2, $3)', [A.gid, U.socio.id, 'Cambiar el logo']);
  assert.equal((await q(U.c1, 'select id from crm_change_requests where group_id = $1', [A.gid])).rows.length, 1);
  await db.close();
});

test('el socio de un proyecto no ve otro proyecto, ni el chat del equipo', async () => {
  const { db, U, q, A, B } = await world();
  await q(U.admin, 'insert into crm_deal_partners (deal_id, profile_id) values ($1, $2)', [A.deal, U.socio.id]);
  assert.deepEqual(await sees(q, U.socio, B), { client: false, plan: null, groups: 0, payments: 0, revisions: 0 });
  await db.query(`insert into crm_group_messages (group_id, author_id, kind, body) values ($1, $2, 'user', 'interno')`, [A.gid, U.dev.id]);
  assert.equal((await q(U.socio, 'select id from crm_group_messages where group_id = $1', [A.gid])).rows.length, 0);
  assert.equal((await q(U.socio, 'select profile_id from crm_group_members where group_id = $1', [A.gid])).rows.length, 0);
  await db.close();
});

test('solo el admin agrega o quita socios; el socio ve solo su propia fila', async () => {
  const { db, U, q, A, B } = await world();
  await assert.rejects(q(U.c1, 'insert into crm_deal_partners (deal_id, profile_id) values ($1, $2)', [A.deal, U.c2.id]));
  await assert.rejects(q(U.v1, 'insert into crm_deal_partners (deal_id, profile_id) values ($1, $2)', [A.deal, U.c2.id]));
  await q(U.admin, 'insert into crm_deal_partners (deal_id, profile_id) values ($1, $2), ($3, $4)', [A.deal, U.socio.id, B.deal, U.c1.id]);
  assert.equal((await q(U.socio, 'select deal_id from crm_deal_partners')).rows.length, 1);
  assert.equal((await q(U.socio, 'delete from crm_deal_partners where deal_id = $1', [A.deal])).affectedRows ?? 0, 0);
  assert.equal((await q(U.admin, 'delete from crm_deal_partners where deal_id = $1', [A.deal])).affectedRows, 1);
  assert.equal((await sees(q, U.socio, A)).client, false);                     // quitado = ya no ve
  await db.close();
});

test('avisos: lo que le llega al cliente con group_id le llega también al socio; lo del equipo no', async () => {
  const { db, U, q, A, B } = await world();
  await q(U.admin, 'insert into crm_deal_partners (deal_id, profile_id) values ($1, $2)', [A.deal, U.socio.id]);
  const mine = async (who) => (await db.query('select type from notifications where user_id = $1 order by created_at', [who.id])).rows.map((r) => r.type);
  const before = (await mine(U.socio)).length;
  await db.query(`insert into notifications (user_id, type, title, payload) values ($1, 'charge_created', 'Pago', $2)`, [U.c1.id, { group_id: A.gid, payment_id: 'x' }]);
  await db.query(`insert into notifications (user_id, type, title, payload) values ($1, 'group_message', 'Chat', $2)`, [U.dev.id, { group_id: A.gid }]);
  await db.query(`insert into notifications (user_id, type, title, payload) values ($1, 'charge_created', 'Otro', $2)`, [U.c2.id, { group_id: B.gid }]);
  await db.query(`insert into notifications (user_id, type, title, payload) values ($1, 'raro', 'Raro', $2)`, [U.c1.id, { group_id: 'no-es-uuid' }]);
  await db.query(`insert into notifications (user_id, type, title, payload) values ($1, 'sin', 'Sin', null)`, [U.c1.id]);
  assert.deepEqual((await mine(U.socio)).slice(before), ['charge_created']);
  // Un aviso que sale de un disparador (la versión publicada avisa al cliente) también se copia.
  assert.equal((await mine(U.c1)).filter((t) => t === 'charge_created').length, 1);
  await db.close();
});
