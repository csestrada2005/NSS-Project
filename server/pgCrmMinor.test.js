import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb } from './pgHarness.js';

// CRM pendientes menores (2026-11-02): la migración 20240120 contra un Postgres real, encadenada después de la 16, 17 y 19.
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

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, role) values ($1, $2, $3)', [id, email, role]);
    return id;
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240117000000_crm_deals')}\n${mig('20240119000000_crm_groups')}\n${mig('20240120000000_crm_minor')}\ncommit;`);
  const inGeneral = async (id) => (await db.query(`select 1 from crm_group_members m join crm_groups g on g.id = m.group_id where g.name = 'General' and m.profile_id = $1`, [id])).rows.length === 1;
  const notes = async (type) => (await db.query('select user_id, body, payload from notifications where type = $1', [type])).rows;
  return { db, U, inGeneral, notes };
}

test('M1 una tarea que el admin manda a otro le avisa a ése (con el id de la tarea)', async () => {
  const w = await world();
  const t = (await w.db.query(`insert into crm_tasks (title, created_by, assigned_to) values ('Subir carrusel', $1, $2) returning id`, [w.U.admin, w.U.v1])).rows[0].id;
  const n = await w.notes('task_assigned');
  assert.equal(n.length, 1);
  assert.deepEqual([n[0].user_id, n[0].body, n[0].payload.task_id], [w.U.v1, 'Subir carrusel', t]);
});

test('M2 una tarea que uno se anota a sí mismo no genera aviso; reasignarla sí avisa al nuevo; editar otra cosa no', async () => {
  const w = await world();
  const t = (await w.db.query(`insert into crm_tasks (title, created_by, assigned_to) values ('Mía', $1, $1) returning id`, [w.U.v1])).rows[0].id;
  assert.equal((await w.notes('task_assigned')).length, 0);
  await w.db.query(`update crm_tasks set status = 'en_curso' where id = $1`, [t]);
  assert.equal((await w.notes('task_assigned')).length, 0);
  await w.db.query(`update crm_tasks set assigned_to = $2 where id = $1`, [t, w.U.v2]);
  const n = await w.notes('task_assigned');
  assert.deepEqual(n.map((x) => x.user_id), [w.U.v2]);
});

test('M3 General: quien se queda sin rol o pasa a cliente sale; al recuperar un rol de equipo vuelve a entrar', async () => {
  const w = await world();
  assert.equal(await w.inGeneral(w.U.v1), true);
  await w.db.query(`update profiles set role = null where id = $1`, [w.U.v1]);
  assert.equal(await w.inGeneral(w.U.v1), false);
  await w.db.query(`update profiles set role = 'marketing' where id = $1`, [w.U.v1]);
  assert.equal(await w.inGeneral(w.U.v1), true);
  await w.db.query(`update profiles set role = 'cliente' where id = $1`, [w.U.v2]);
  assert.equal(await w.inGeneral(w.U.v2), false);
  assert.equal(await w.inGeneral(w.U.admin), true);
});
