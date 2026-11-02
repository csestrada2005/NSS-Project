import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 5 (2026-11-02): la migración 20240121 contra un Postgres real, encadenada después de la 16, 17 y 19.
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
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin', 'Ana Admin'), v1: await u('v1@nebustudio.com', 'vendedor', 'Vera'),
    dev1: await u('d1@nebustudio.com', 'dev', 'Dani'), dev2: await u('d2@nebustudio.com', 'dev', 'Dora') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240117000000_crm_deals')}\n${mig('20240119000000_crm_groups')}\n${mig('20240121000000_crm_project_updates')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  // Un proyecto ganado; el admin agrega a dev1 (dev2 queda fuera).
  const deal = (await db.query(`insert into deals (user_id, title, value) values ($1, 'Sitio Luna', 25000) returning id`, [U.v1.id])).rows[0].id;
  await db.query(`update deals set stage = 'closed_won' where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev1.id, U.admin.id]);
  const post = (who, body, group = gid) => q(who, 'insert into crm_project_updates (group_id, author_id, body) values ($1, $2, $3)', [group, who.id, body]);
  return { db, U, q, gid, post };
}

test('U1 el dev del proyecto escribe un update; el grupo recibe un mensaje de sistema con su nombre y el vendedor lo lee', async () => {
  const w = await world();
  await w.post(w.U.dev1, 'Ya está el diseño de la portada');
  const msg = (await w.db.query(`select kind, author_id, body from crm_group_messages where group_id = $1 and body like 'Update%'`, [w.gid])).rows;
  assert.equal(msg.length, 1);
  assert.deepEqual([msg[0].kind, msg[0].author_id], ['system', null]);
  assert.equal(msg[0].body, 'Update de Dani: Ya está el diseño de la portada');
  assert.equal((await w.q(w.U.v1, 'select * from crm_project_updates where group_id = $1', [w.gid])).rows.length, 1);
});

test('U2 el vendedor no puede escribir updates, aunque sea miembro del grupo', async () => {
  const w = await world();
  await assert.rejects(w.post(w.U.v1, 'Yo lo hago'));
  assert.equal((await w.db.query('select count(*)::int n from crm_project_updates')).rows[0].n, 0);
});

test('U3 un dev que NO está en el grupo no puede escribir ni leer; tampoco puede firmar como otro', async () => {
  const w = await world();
  await w.post(w.U.dev1, 'Avance');
  await assert.rejects(w.post(w.U.dev2, 'Intruso'));
  assert.equal((await w.q(w.U.dev2, 'select * from crm_project_updates')).rows.length, 0);
  await assert.rejects(w.q(w.U.dev1, 'insert into crm_project_updates (group_id, author_id, body) values ($1, $2, $3)', [w.gid, w.U.dev2.id, 'Falso']));
});

test('U4 el admin escribe y ve todo; el texto vacío o demasiado largo se rechaza; sólo en grupos de proyecto', async () => {
  const w = await world();
  await w.post(w.U.admin, 'Revisado');
  assert.equal((await w.q(w.U.admin, 'select * from crm_project_updates')).rows.length, 1);
  await assert.rejects(w.post(w.U.dev1, ''));
  await assert.rejects(w.post(w.U.dev1, 'x'.repeat(2001)));
  const general = (await w.db.query(`select id from crm_groups where kind = 'team'`)).rows[0].id;
  await assert.rejects(w.post(w.U.admin, 'En General', general));
});
