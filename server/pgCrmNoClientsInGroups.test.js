import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb } from './pgHarness.js';

// Grupos sin clientes (2026-12-12): la migración 20240177 contra un Postgres real, encadenada después de la 16, 17, 19 y 20.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');

const BEFORE = `
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
create table profiles (id uuid primary key references auth.users(id), email text, full_name text, role text, created_at timestamptz not null default now());
create table contacts (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), name text not null, email text, phone text, type text, status text, created_at timestamptz not null default now());
create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, type text not null, title text not null, body text, payload jsonb, read boolean not null default false, created_at timestamptz not null default now());
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', created_at timestamptz not null default now());
`;

test('un cliente nunca queda en un grupo: ya metido sale, agregarlo se ignora, y al volverse cliente sale de todos', async () => {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, role) values ($1, $2, $3)', [id, email, role]);
    return id;
  };
  const admin = await u('a@nebustudio.com', 'admin'), v1 = await u('v1@nebustudio.com', 'vendedor'), c1 = await u('c1@gmail.com', 'cliente');
  await db.exec(['begin;', ...['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240120000000_crm_minor'].map(mig), 'commit;'].join('\n'));
  const gid = (await db.query(`insert into crm_groups (name, kind, created_by) values ('Proyecto X', 'project', $1) returning id`, [admin])).rows[0].id;
  // el residuo de antes: un cliente metido a mano en un grupo
  await db.query('insert into crm_group_members (group_id, profile_id) values ($1, $2), ($1, $3)', [gid, c1, v1]);
  const groupsOf = async (id) => (await db.query('select count(*)::int n from crm_group_members where profile_id = $1', [id])).rows[0].n;
  assert.equal(await groupsOf(c1), 1);

  await db.exec(['begin;', mig('20240177000000_crm_no_clients_in_groups'), 'commit;'].join('\n'));
  assert.equal(await groupsOf(c1), 0, 'la migración saca al cliente que ya estaba');
  assert.equal(await groupsOf(v1), 2, 'al vendedor no lo toca (su grupo + General)');

  await db.query('insert into crm_group_members (group_id, profile_id) values ($1, $2)', [gid, c1]);
  assert.equal(await groupsOf(c1), 0, 'agregar a un cliente se ignora sin error');
  await db.query('insert into crm_group_members (group_id, profile_id) values ($1, $2) on conflict do nothing', [gid, admin]);
  assert.equal(await groupsOf(admin), 2, 'agregar a alguien del equipo sigue funcionando');

  await db.query(`update profiles set role = 'cliente' where id = $1`, [v1]);
  assert.equal(await groupsOf(v1), 0, 'al volverse cliente sale de todos los grupos, no sólo de General');
  await db.query(`update profiles set role = null where id = $1`, [admin]);
  assert.equal(await groupsOf(admin), 1, 'sin rol sólo sale de General, como antes');
});
