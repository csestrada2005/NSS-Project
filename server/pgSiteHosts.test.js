import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser, rejected, count } from './pgHarness.js';

// A2a (2026-11-10): la migración 20240151 contra un Postgres real. Estado REAL de antes: forge_projects (con `kind` de la 20240150).
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');

async function world() {
  const db = await newDb();
  await db.exec(`
    create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), name text not null, created_at timestamptz not null default now());
    alter table forge_projects enable row level security;
    create policy "owner" on forge_projects for all using (auth.uid() = user_id);
  `);
  await db.exec(mig('20240150000000_forge_static_sites'));
  await db.exec(mig('20240151000000_forge_site_hosts'));
  const u1 = (await db.query("insert into auth.users (email) values ('u1@x.com') returning id")).rows[0].id;
  const p1 = (await db.query("insert into forge_projects (user_id, name, kind) values ($1, 'a', 'static') returning id", [u1])).rows[0].id;
  return { db, u1, p1 };
}
const T = (c) => c.repeat(26);

test('el token debe ser base32 en minúsculas de 26 caracteres; kind sólo preview o client', async () => {
  const { db, p1 } = await world();
  for (const bad of ['corto', 'A'.repeat(26), '1'.repeat(26), `${'a'.repeat(25)}-`, 'a'.repeat(27)]) {
    assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id) values ($1, $2)", [bad, p1]), true, bad);
  }
  assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id) values ($1, $2)", [T('a'), p1]), false);
  assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id, kind) values ($1, $2, 'raro')", [T('b'), p1]), true);
});

test('una sola dirección de estudio viva por proyecto; revocada deja crear otra; las de cliente pueden ser varias', async () => {
  const { db, p1 } = await world();
  await db.query("insert into forge_site_hosts (token, project_id) values ($1, $2)", [T('a'), p1]);
  assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id) values ($1, $2)", [T('b'), p1]), true);
  await db.query("update forge_site_hosts set revoked_at = now() where token = $1", [T('a')]);
  assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id) values ($1, $2)", [T('b'), p1]), false);
  assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id, kind) values ($1, $2, 'client')", [T('c'), p1]), false);
  assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id, kind) values ($1, $2, 'client')", [T('d'), p1]), false);
});

test('nadie con sesión lee ni escribe los tokens (sólo el servidor); borrar el proyecto borra su dirección', async () => {
  const { db, u1, p1 } = await world();
  await db.query("insert into forge_site_hosts (token, project_id) values ($1, $2)", [T('a'), p1]);
  await asUser(db, u1, async () => {                                   // ni el dueño del proyecto
    assert.equal((await db.query('select count(*)::int n from forge_site_hosts')).rows[0].n, 0);
    assert.equal(await rejected(db, "insert into forge_site_hosts (token, project_id) values ($1, $2)", [T('z'), p1]), true);
    assert.equal((await db.query("update forge_site_hosts set revoked_at = now()")).affectedRows, 0);
    assert.equal((await db.query("delete from forge_site_hosts")).affectedRows, 0);
  });
  assert.equal(await count(db, 'forge_site_hosts'), 1);
  await db.query('delete from forge_projects where id = $1', [p1]);
  assert.equal(await count(db, 'forge_site_hosts'), 0);
});

test('la migración se puede aplicar dos veces', async () => {
  const { db } = await world();
  await db.exec(mig('20240151000000_forge_site_hosts'));
});
