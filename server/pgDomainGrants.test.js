import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { rejected } from './pgHarness.js';

// La migración de forge_domain_grants (DB principal de Wyrd) contra un Postgres real.
const SQL = readFileSync(new URL('../supabase/migrations/20240113000000_forge_domain_grants.sql', import.meta.url), 'utf8');

async function db() {
  const d = new PGlite();
  await d.exec('create table public.forge_projects (id uuid primary key default gen_random_uuid(), name text);');
  await d.exec(SQL);
  return d;
}
const project = async (d) => (await d.query("insert into public.forge_projects (name) values ('p') returning id")).rows[0].id;

test('se aplica dos veces sin error; un dominio pertenece a UN solo proyecto', async () => {
  const d = await db();
  await d.exec(SQL);
  const [a, b] = [await project(d), await project(d)];
  await d.query("insert into public.forge_domain_grants (domain, project_id) values ('nebustudio.com', $1)", [a]);
  assert.equal(await rejected(d, "insert into public.forge_domain_grants (domain, project_id) values ('nebustudio.com', $1)", [b]), true);
});

test('sólo minúsculas, sólo los dos orígenes, y al borrar el proyecto se va su asignación', async () => {
  const d = await db();
  const a = await project(d);
  assert.equal(await rejected(d, "insert into public.forge_domain_grants (domain, project_id) values ('NebuStudio.com', $1)", [a]), true);
  assert.equal(await rejected(d, "insert into public.forge_domain_grants (domain, project_id, source) values ('x.com', $1, 'otro')", [a]), true);
  await d.query("insert into public.forge_domain_grants (domain, project_id, source) values ('x.com', $1, 'external')", [a]);
  await d.query('delete from public.forge_projects where id = $1', [a]);
  assert.equal((await d.query('select count(*)::int n from public.forge_domain_grants')).rows[0].n, 0);
});

test('RLS encendido y sin políticas (sólo el servidor la usa)', async () => {
  const d = await db();
  assert.equal((await d.query("select relrowsecurity from pg_class where relname = 'forge_domain_grants'")).rows[0].relrowsecurity, true);
  assert.equal((await d.query("select count(*)::int n from pg_policies where tablename = 'forge_domain_grants'")).rows[0].n, 0);
});
