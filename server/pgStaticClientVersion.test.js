import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, rejected } from './pgHarness.js';

// CL-1 (2026-11-13): la migración 20240153 contra un Postgres real. Estado REAL de antes: crm_client_previews tal como la creó la 20240122
// (con el check inline de html 1..8 000 000) y forge_site_hosts de la 20240151. Se simplifican crm_groups y published_by (no importan aquí).
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');
const T = (c) => c.repeat(26);

async function world() {
  const db = await newDb();
  await db.exec(`
    create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), name text not null, created_at timestamptz not null default now());
    create table crm_groups (id uuid primary key default gen_random_uuid());
    create table crm_client_previews (
      group_id uuid primary key references crm_groups(id) on delete cascade,
      forge_project_id uuid not null,
      html text not null check (char_length(html) between 1 and 8000000),
      published_by uuid not null references auth.users(id),
      published_at timestamptz not null default now()
    );
  `);
  await db.exec(mig('20240150000000_forge_static_sites'));
  await db.exec(mig('20240151000000_forge_site_hosts'));
  await db.exec(mig('20240153000000_static_client_version'));
  const u = (await db.query("insert into auth.users (email) values ('u@x.com') returning id")).rows[0].id;
  const p = (await db.query("insert into forge_projects (user_id, name, kind) values ($1, 'a', 'static') returning id", [u])).rows[0].id;
  const g = (await db.query('insert into crm_groups default values returning id')).rows[0].id;
  return { db, u, p, g };
}

test('html vacío solo se acepta con site_token; sin token sigue exigiendo 1..8 000 000 caracteres', async () => {
  const { db, u, p, g } = await world();
  const ins = (html, token) => rejected(db, 'insert into crm_client_previews (group_id, forge_project_id, html, published_by, site_token) values ($1, $2, $3, $4, $5) on conflict (group_id) do update set html = excluded.html, site_token = excluded.site_token', [g, p, html, u, token]);
  assert.equal(await ins('', null), true);
  assert.equal(await ins('<html></html>', null), false);
  assert.equal(await ins('', T('a')), false);
  assert.equal(await ins('x'.repeat(8000001), null), true);
  assert.equal(await ins('x'.repeat(8000001), T('a')), true);
});

test('una sola copia de cliente viva por proyecto; revocada deja crear otra; la de estudio es aparte', async () => {
  const { db, p } = await world();
  const host = (t, kind) => rejected(db, 'insert into forge_site_hosts (token, project_id, kind, version_id) values ($1, $2, $3, gen_random_uuid())', [t, p, kind]);
  assert.equal(await host(T('a'), 'client'), false);
  assert.equal(await host(T('b'), 'client'), true);
  assert.equal(await host(T('c'), 'preview'), false);
  await db.query('update forge_site_hosts set revoked_at = now() where token = $1', [T('a')]);
  assert.equal(await host(T('b'), 'client'), false);
});
