import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 6a (2026-11-02): la migración 20240122 contra un Postgres real, encadenada después de la 16, 17, 19 y 21.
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
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel'];

async function world(before = '') {
  const db = await newDb();
  await db.exec(BEFORE + before);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin', 'Ana'), v1: await u('v1@nebustudio.com', 'vendedor', 'Vera'),
    dev1: await u('d1@nebustudio.com', 'dev', 'Dani'), dev2: await u('d2@nebustudio.com', 'dev', 'Dora'),
    c1: await u('c1@gmail.com', 'cliente', 'Cli Uno'), c2: await u('c2@gmail.com', 'cliente', 'Cli Dos') };
  await db.exec(`begin;\n${CHAIN.map(mig).join('\n')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, 'Sitio Luna', 25000, $2) returning id`, [U.v1.id, U.c1.id])).rows[0].id;
  await db.query(`update deals set stage = 'closed_won' where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev1.id, U.admin.id]);
  const PROJ = '11111111-1111-1111-1111-111111111111';
  const publish = (who, html = '<html>v1</html>') => q(who, 'insert into crm_client_previews (group_id, forge_project_id, html, published_by) values ($1, $2, $3, $4)', [gid, PROJ, html, who.id]);
  return { db, U, q, gid, PROJ, publish };
}

test('K1 el cliente lee su proyecto, sus updates y la versión publicada; NO el chat ni los miembros; otro cliente no ve nada', async () => {
  const w = await world();
  await w.q(w.U.dev1, 'insert into crm_project_updates (group_id, author_id, body) values ($1, $2, $3)', [w.gid, w.U.dev1.id, 'Portada lista']);
  await w.publish(w.U.dev1);
  assert.equal((await w.q(w.U.c1, 'select * from crm_groups')).rows.length, 1);
  assert.equal((await w.q(w.U.c1, 'select * from crm_project_updates')).rows.length, 1);
  assert.equal((await w.q(w.U.c1, 'select html from crm_client_previews')).rows[0].html, '<html>v1</html>');
  assert.equal((await w.q(w.U.c1, 'select * from crm_group_messages')).rows.length, 0);
  assert.equal((await w.q(w.U.c1, 'select * from crm_group_members')).rows.length, 0);
  for (const t of ['crm_groups', 'crm_project_updates', 'crm_client_previews']) assert.equal((await w.q(w.U.c2, `select * from ${t}`)).rows.length, 0, t);
});

test('K2 publicar: el dev del grupo publica y republica (reemplaza la versión); vendedor, dev ajeno y cliente no pueden', async () => {
  const w = await world();
  await w.publish(w.U.dev1);
  await w.q(w.U.dev1, 'update crm_client_previews set html = $2, published_at = now() where group_id = $1', [w.gid, '<html>v2</html>']);
  assert.equal((await w.q(w.U.c1, 'select html from crm_client_previews')).rows[0].html, '<html>v2</html>');
  const w2 = await world();
  for (const who of [w2.U.v1, w2.U.dev2, w2.U.c1]) await assert.rejects(w2.publish(who), who.email);
  assert.equal((await w2.db.query('select count(*)::int n from crm_client_previews')).rows[0].n, 0);
  // un dev ajeno tampoco puede pisar la versión existente
  await w2.publish(w2.U.dev1);
  const r = await w2.q(w2.U.dev2, `update crm_client_previews set html = 'x' where group_id = $1 returning 1`, [w2.gid]);
  assert.equal(r.rows.length, 0);
  assert.equal((await w2.db.query('select html from crm_client_previews')).rows[0].html, '<html>v1</html>');
});

test('K3 el cliente pide un cambio: mensaje de sistema en el grupo y aviso a admin, vendedor y dev; nadie más puede pedirlo', async () => {
  const w = await world();
  await w.q(w.U.c1, 'insert into crm_change_requests (group_id, author_id, body) values ($1, $2, $3)', [w.gid, w.U.c1.id, 'Cambiar el logo']);
  const msg = (await w.db.query(`select kind, author_id, body from crm_group_messages where body like 'El cliente pidió%'`)).rows;
  assert.deepEqual([msg.length, msg[0].kind, msg[0].author_id, msg[0].body], [1, 'system', null, 'El cliente pidió un cambio: Cambiar el logo']);
  const notes = (await w.db.query(`select user_id from notifications where type = 'change_request'`)).rows.map((r) => r.user_id).sort();
  assert.deepEqual(notes, [w.U.admin.id, w.U.v1.id, w.U.dev1.id].sort());
  for (const who of [w.U.c2, w.U.dev1, w.U.v1]) {
    await assert.rejects(w.q(who, 'insert into crm_change_requests (group_id, author_id, body) values ($1, $2, $3)', [w.gid, who.id, 'x']), who.email);
  }
  assert.equal((await w.q(w.U.c2, 'select * from crm_change_requests')).rows.length, 0);
  assert.equal((await w.q(w.U.dev1, 'select * from crm_change_requests')).rows.length, 1);
});

test('K4 archivos del cliente: sube archivo y enlace; enlace inválido se rechaza; el equipo los ve; otro cliente no', async () => {
  const w = await world();
  const ins = (who, kind, name, path, url) => w.q(who, 'insert into crm_client_files (group_id, uploader_id, kind, name, path, url) values ($1, $2, $3, $4, $5, $6)', [w.gid, who.id, kind, name, path, url]);
  await ins(w.U.c1, 'file', 'brief.pdf', `${w.gid}/brief.pdf`, null);
  await ins(w.U.c1, 'link', 'Referencia', null, 'https://nebu.mx/ref');
  await assert.rejects(ins(w.U.c1, 'link', 'Malo', null, 'javascript:alert(1)'));
  await assert.rejects(ins(w.U.c1, 'file', 'sinruta', null, null));
  await assert.rejects(ins(w.U.c2, 'link', 'Ajeno', null, 'https://x.mx'));
  assert.equal((await w.q(w.U.dev1, 'select * from crm_client_files')).rows.length, 2);
  assert.equal((await w.q(w.U.c2, 'select * from crm_client_files')).rows.length, 0);
  assert.equal((await w.db.query(`select count(*)::int n from notifications where type = 'client_file'`)).rows[0].n, 6);   // 2 archivos x 3 miembros
});

test('K5 con esquema storage la migración crea el bucket privado (10 MB) y sus 2 políticas', async () => {
  const w = await world(`
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  `);
  const b = (await w.db.query(`select public, file_size_limit::int lim from storage.buckets where id = 'client-files'`)).rows;
  assert.deepEqual([b.length, b[0].public, b[0].lim], [1, false, 10485760]);
  const p = (await w.db.query(`select policyname from pg_policies where schemaname = 'storage' order by 1`)).rows.map((r) => r.policyname);
  assert.deepEqual(p, ['client-files: insert', 'client-files: read']);
});
