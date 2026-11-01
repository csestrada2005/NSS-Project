import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 1 (2026-11-01): la migración 20240115 contra un Postgres real que replica las políticas ACTUALES de la
// DB principal (pegadas de pg_policies). Se comprueba el ANTES (el hueco existe: la prueba puede fallar) y el DESPUÉS.
const MIGRATION = readFileSync(new URL('../supabase/migrations/20240115000000_crm_roles_and_lockdown.sql', import.meta.url), 'utf8');
const STAFF = `exists (select 1 from profiles where profiles.id = auth.uid() and profiles.role = any (array['admin','dev','vendedor']))`;

const BEFORE = `
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;

create table profiles (id uuid primary key references auth.users(id), email text, role text, pending_role text, role_approved boolean not null default false,
  constraint profiles_role_check check (role = any (array['admin','vendedor','dev','cliente'])));
alter table profiles enable row level security;
create policy "profiles: own read" on profiles for select using (auth.uid() = id);
create policy "profiles: own update" on profiles for update using (auth.uid() = id);

create function protect_profile_privileges() returns trigger language plpgsql set search_path = public as $$
declare jwt_role text := auth.jwt() ->> 'role';
begin
  if new.role is not distinct from old.role and new.role_approved is not distinct from old.role_approved then return new; end if;
  if jwt_role is null or jwt_role = 'service_role' then return new; end if;
  if auth.uid() = old.id and old.role is null and new.role = 'cliente' then return new; end if;
  raise exception 'role and role_approved can only be changed by the server' using errcode = '42501';
end; $$;
create trigger protect_profile_privileges before update on profiles for each row execute function protect_profile_privileges();

create table deals (id uuid primary key default gen_random_uuid(), user_id uuid, client_profile_id uuid, title text, value numeric, stage text, deposit_paid boolean default false);
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "client_can_update_for_revision" on deals for update using (auth.uid() = client_profile_id) with check (auth.uid() = client_profile_id);
create policy "client_can_view" on deals for select using (auth.uid() = client_profile_id);
create policy "developer_full_access" on deals for all using (auth.uid() = user_id);
create policy "users_own_deals" on deals for all using (auth.uid() = user_id or auth.uid() = client_profile_id);

create table deal_revisions (id uuid primary key default gen_random_uuid(), deal_id uuid, note text);
alter table deal_revisions enable row level security;
create policy "client_can_view_and_revise" on deal_revisions for all using (auth.uid() = (select deals.client_profile_id from deals where deals.id = deal_revisions.deal_id));
create policy "developer_full_access" on deal_revisions for all using (auth.uid() = (select deals.user_id from deals where deals.id = deal_revisions.deal_id));

create table projects (id uuid primary key default gen_random_uuid(), user_id uuid, client_profile_id uuid);
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid, project_id uuid, recipient_profile_id uuid, amount numeric, status text default 'pending');
alter table payments enable row level security;
create policy "Users can manage own payments" on payments for all using (auth.uid() = user_id);
create policy "payments: staff read" on payments for select using (${STAFF});
create policy "payments: staff update" on payments for update using (${STAFF});
create policy "payments: staff write" on payments for insert with check (${STAFF});
create policy "users_see_own_payments" on payments for all using (auth.uid() = user_id or auth.uid() = recipient_profile_id);
create policy "users_view_own_payments" on payments for select using (auth.uid() = user_id or auth.uid() = recipient_profile_id);
`;

async function world(applyMigration) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, role) values ($1, $2, $3)', [id, email, role]);
    return id;
  };
  const ids = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    fin: await u('f@nebustudio.com', null), client: await u('c@gmail.com', 'cliente'), nobody: await u('x@gmail.com', null) };
  const deal = (await db.query('insert into deals (user_id, client_profile_id, title, value, stage) values ($1, $2, $3, 1000, $4) returning id', [ids.v1, ids.client, 'Sitio', 'proposal'])).rows[0].id;
  await db.query('insert into deal_revisions (deal_id, note) values ($1, $2)', [deal, 'r1']);
  await db.query('insert into payments (user_id, recipient_profile_id, amount) values ($1, $2, 500), ($3, null, 700)', [ids.v1, ids.client, ids.v2]);
  if (applyMigration) await db.exec(`begin;\n${MIGRATION}\ncommit;`);
  // Con sesión: JWT con rol `authenticated` (el harness sólo fija auth.uid()).
  const as = (id, fn) => asUser(db, id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '{"role":"authenticated"}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const affected = (id, sql, params) => as(id, async () => (await db.query(sql, params)).affectedRows ?? 0);
  const count = (id, table) => as(id, async () => (await db.query(`select count(*)::int n from ${table}`)).rows[0].n);
  return { db, ids, deal, as, affected, count };
}

test('ANTES de la migración el hueco existe (la prueba puede fallar)', async () => {
  const w = await world(false);
  assert.equal(await w.affected(w.ids.client, `update deals set value = 1, deposit_paid = true where id = $1`, [w.deal]), 1);
  assert.equal(await w.affected(w.ids.client, `update payments set status = 'paid' where recipient_profile_id = $1`, [w.ids.client]), 1);
  assert.equal(await w.count(w.ids.v2, 'payments'), 2, 'un vendedor ve los pagos de otro');
  await w.as(w.ids.nobody, () => w.db.query(`update profiles set role = 'cliente' where id = $1`, [w.ids.nobody]));
});

test('DESPUÉS: el cliente lee su deal, sus revisiones y sus pagos, pero no escribe ninguno', async () => {
  const w = await world(true);
  const c = w.ids.client;
  assert.equal(await w.count(c, 'deals'), 1);
  assert.equal(await w.count(c, 'deal_revisions'), 1);
  assert.equal(await w.count(c, 'payments'), 1);
  assert.equal(await w.affected(c, `update deals set value = 1, deposit_paid = true where id = $1`, [w.deal]), 0);
  assert.equal(await w.affected(c, `delete from deals where id = $1`, [w.deal]), 0);
  assert.equal(await w.affected(c, `update payments set status = 'paid'`, []), 0);
  assert.equal(await w.affected(c, `delete from payments`, []), 0);
  assert.equal(await w.affected(c, `delete from deal_revisions`, []), 0);
  await assert.rejects(() => w.as(c, () => w.db.query(`insert into deal_revisions (deal_id, note) values ($1, 'x')`, [w.deal])));
});

test('DESPUÉS (F2): un cliente no ve el deal ni los pagos de otro', async () => {
  const w = await world(true);
  assert.equal(await w.count(w.ids.nobody, 'deals'), 0);
  assert.equal(await w.count(w.ids.nobody, 'payments'), 0);
});

test('DESPUÉS: el vendedor sólo ve y edita sus pagos; el admin ve todos; un rol nuevo no ve ninguno', async () => {
  const w = await world(true);
  assert.equal(await w.count(w.ids.v1, 'payments'), 1);
  assert.equal(await w.count(w.ids.v2, 'payments'), 1);
  assert.equal(await w.affected(w.ids.v1, `update payments set status = 'paid'`, []), 1);
  assert.equal(await w.count(w.ids.admin, 'payments'), 2);
  assert.equal(await w.affected(w.ids.admin, `update payments set status = 'paid'`, []), 2);
  await w.db.query(`update profiles set role = 'finanzas' where id = $1`, [w.ids.fin]);
  assert.equal(await w.count(w.ids.fin, 'payments'), 0);
});

test('DESPUÉS: los roles nuevos existen; nadie se autoasigna rol, ni cliente; el servidor sí puede', async () => {
  const w = await world(true);
  for (const role of ['marketing', 'disenadora', 'finanzas', 'socio', 'vendedor']) {
    await w.db.query(`update profiles set role = $1 where id = $2`, [role, w.ids.nobody]); // sin JWT = servidor/SQL Editor
  }
  await w.db.query(`update profiles set role = null where id = $1`, [w.ids.nobody]);
  await assert.rejects(() => w.as(w.ids.nobody, () => w.db.query(`update profiles set role = 'cliente' where id = $1`, [w.ids.nobody])), /only be changed by the server/);
  await assert.rejects(() => w.as(w.ids.nobody, () => w.db.query(`update profiles set role = 'admin' where id = $1`, [w.ids.nobody])), /only be changed by the server/);
  await assert.rejects(() => w.db.query(`update profiles set role = 'jefe' where id = $1`, [w.ids.nobody]), /profiles_role_check/);
  await w.as(w.ids.nobody, () => w.db.query(`update profiles set pending_role = 'vendedor' where id = $1`, [w.ids.nobody])); // pedir sigue permitido
});
