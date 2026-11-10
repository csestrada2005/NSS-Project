import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser, rejected } from './pgHarness.js';

// Carril estático (A1, 2026-11-10): la migración 20240150 contra un Postgres real. Estado REAL de antes: forge_projects con su
// política "owner" (ALL) y filas que ya existen (los proyectos de hoy).
const MIG = readFileSync(new URL('../supabase/migrations/20240150000000_forge_static_sites.sql', import.meta.url), 'utf8');

async function world() {
  const db = await newDb();
  await db.exec(`
    create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), initial_prompt text, name text not null, created_at timestamptz not null default now());
    alter table forge_projects enable row level security;
    create policy "owner" on forge_projects for all using (auth.uid() = user_id);
  `);
  const u1 = (await db.query("insert into auth.users (email) values ('u1@x.com') returning id")).rows[0].id;
  const u2 = (await db.query("insert into auth.users (email) values ('u2@x.com') returning id")).rows[0].id;
  const old = (await db.query("insert into forge_projects (user_id, name) values ($1, 'viejo') returning id", [u1])).rows[0].id;
  await db.exec(MIG);
  return { db, u1, u2, old };
}

test('proyectos que ya existen quedan generated; el tipo sólo admite generated o static', async () => {
  const { db, old, u1 } = await world();
  assert.equal((await db.query('select kind from forge_projects where id = $1', [old])).rows[0].kind, 'generated');
  assert.equal(await rejected(db, "insert into forge_projects (user_id, name, kind) values ($1, 'x', 'raro')", [u1]), true);
  assert.equal(await rejected(db, "insert into forge_projects (user_id, name, kind) values ($1, 'x', 'static')", [u1]), false);
});

test('la migración se puede aplicar dos veces sin error', async () => {
  const { db } = await world();
  await db.exec(MIG);
});

test('el dueño LEE su índice de archivos; otro usuario no; nadie con sesión lo escribe; borrar el proyecto lo borra', async () => {
  const { db, u1, u2, old } = await world();
  await db.query("insert into forge_site_files (project_id, path, size_bytes, content_type, stored_in) values ($1, 'index.html', 10, 'text/html', 'files')", [old]);
  assert.equal(await asUser(db, u1, async () => (await db.query('select count(*)::int n from forge_site_files')).rows[0].n), 1);
  assert.equal(await asUser(db, u2, async () => (await db.query('select count(*)::int n from forge_site_files')).rows[0].n), 0);
  await asUser(db, u1, async () => {
    assert.equal(await rejected(db, "insert into forge_site_files (project_id, path, size_bytes, content_type, stored_in) values ($1, 'x.css', 1, 'text/css', 'files')", [old]), true);
    assert.equal((await db.query("update forge_site_files set size_bytes = 99 where path = 'index.html'")).affectedRows, 0);
    assert.equal((await db.query("delete from forge_site_files where path = 'index.html'")).affectedRows, 0);
  });
  assert.equal(await rejected(db, "insert into forge_site_files (project_id, path, size_bytes, content_type, stored_in) values ($1, 'a', 1, 'x', 'otro')", [old]), true);
  await db.query('delete from forge_projects where id = $1', [old]);
  assert.equal((await db.query('select count(*)::int n from forge_site_files')).rows[0].n, 0);
});
