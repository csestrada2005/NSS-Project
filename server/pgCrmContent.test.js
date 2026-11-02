import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 7a (2026-11-02): la migración 20240123 contra un Postgres real, encadenada después de la 20240116.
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
`;

async function world(before = '') {
  const db = await newDb();
  await db.exec(BEFORE + before);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), m1: await u('m1@nebustudio.com', 'marketing'), m2: await u('m2@nebustudio.com', 'marketing'),
    d1: await u('dis@nebustudio.com', 'disenadora'), v1: await u('v@nebustudio.com', 'vendedor'), dev: await u('dev@nebustudio.com', 'dev'),
    fin: await u('f@nebustudio.com', 'finanzas'), c1: await u('c@gmail.com', 'cliente') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240123000000_crm_content')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const add = (who, kind, title = 'T', extra = {}) => q(who, 'insert into crm_content_items (kind, title, link, images, created_by) values ($1, $2, $3, $4, $5) returning id',
    [kind, title, extra.link ?? null, extra.images ?? [], who.id]);
  return { db, U, q, add };
}

test('P1 marketing crea los 4 tipos; la diseñadora y el admin los ven; marketing ve las ideas de la diseñadora', async () => {
  const w = await world();
  for (const k of ['carrusel', 'plan', 'idea', 'publicado']) await w.add(w.U.m1, k);
  await w.add(w.U.d1, 'idea', 'De la diseñadora');
  for (const who of [w.U.d1, w.U.admin, w.U.m2]) assert.equal((await w.q(who, 'select * from crm_content_items')).rows.length, 5, who.email);
});

test('P2 la diseñadora sólo puede crear ideas (ni plan, ni carrusel, ni publicado)', async () => {
  const w = await world();
  for (const k of ['plan', 'carrusel', 'publicado']) await assert.rejects(w.add(w.U.d1, k), k);
  await w.add(w.U.d1, 'idea');
  // ni cambiando una idea suya a otro tipo
  const r = await w.q(w.U.d1, `update crm_content_items set kind = 'plan' where created_by = $1 returning 1`, [w.U.d1.id]).catch(() => 'rejected');
  assert.ok(r === 'rejected' || r.rows.length === 0);
  assert.equal((await w.db.query(`select kind from crm_content_items`)).rows[0].kind, 'idea');
});

test('P3 cada quien edita y borra lo suyo; marketing no toca lo de otro; el admin sí', async () => {
  const w = await world();
  const id = (await w.add(w.U.m1, 'plan', 'Plan nov')).rows[0].id;
  assert.equal((await w.q(w.U.m1, `update crm_content_items set title = 'Plan nov v2' where id = $1 returning 1`, [id])).rows.length, 1);
  assert.equal((await w.q(w.U.m2, `update crm_content_items set title = 'Robado' where id = $1 returning 1`, [id])).rows.length, 0);
  assert.equal((await w.q(w.U.m2, `delete from crm_content_items where id = $1 returning 1`, [id])).rows.length, 0);
  assert.equal((await w.q(w.U.admin, `update crm_content_items set title = 'Admin' where id = $1 returning 1`, [id])).rows.length, 1);
  assert.equal((await w.q(w.U.m1, `delete from crm_content_items where id = $1 returning 1`, [id])).rows.length, 1);
});

test('P4 vendedor, dev, finanzas y cliente no leen ni escriben', async () => {
  const w = await world();
  await w.add(w.U.m1, 'idea');
  for (const who of [w.U.v1, w.U.dev, w.U.fin, w.U.c1]) {
    assert.equal((await w.q(who, 'select * from crm_content_items')).rows.length, 0, who.email);
    await assert.rejects(w.add(who, 'idea'), who.email);
  }
});

test('P5 validaciones: enlace sólo http(s), título 1-200, máximo 10 imágenes, tipo inválido', async () => {
  const w = await world();
  await assert.rejects(w.add(w.U.m1, 'idea', 'x', { link: 'javascript:alert(1)' }));
  await assert.rejects(w.add(w.U.m1, 'idea', ''));
  await assert.rejects(w.add(w.U.m1, 'idea', 'x'.repeat(201)));
  await assert.rejects(w.add(w.U.m1, 'idea', 'x', { images: Array.from({ length: 11 }, (_, i) => `u/${i}.png`) }));
  await assert.rejects(w.add(w.U.m1, 'otro'));
  await w.add(w.U.m1, 'idea', 'ok', { link: 'https://instagram.com/p/1', images: ['u/1.png'] });
});

test('P6 con esquema storage la migración crea el bucket privado (10 MB, sólo imágenes) y sus 3 políticas', async () => {
  const w = await world(`
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  `);
  const b = (await w.db.query(`select public, file_size_limit::int lim, allowed_mime_types m from storage.buckets where id = 'content-files'`)).rows;
  assert.deepEqual([b.length, b[0].public, b[0].lim, b[0].m.includes('application/pdf')], [1, false, 10485760, false]);
  const p = (await w.db.query(`select policyname from pg_policies where schemaname = 'storage' order by 1`)).rows.map((r) => r.policyname);
  assert.deepEqual(p, ['content-files: delete', 'content-files: insert', 'content-files: read']);
});
