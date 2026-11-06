import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb } from './pgHarness.js';

// Conectores, bloque 4: la migración 20240149 contra un Postgres real. Una fila por proyecto, se borra con él, el navegador no la ve.
const sql = readFileSync(new URL('../supabase/migrations/20240149000000_forge_site_google.sql', import.meta.url), 'utf8');
const UID = '11111111-1111-1111-1111-111111111111';
const PID = '22222222-2222-2222-2222-222222222222';

async function world() {
  const db = await newDb();
  await db.exec(`create table forge_projects (id uuid primary key, name text);
    insert into auth.users (id) values ('${UID}'); insert into forge_projects values ('${PID}', 'Sitio');`);
  await db.exec(sql);
  return db;
}

test('una fila por proyecto y se borra con el proyecto', async () => {
  const db = await world();
  await db.exec(`insert into forge_site_google (project_id, forms_sheet_id) values ('${PID}', 'S1')`);
  await assert.rejects(db.exec(`insert into forge_site_google (project_id) values ('${PID}')`));
  await db.exec(`delete from forge_projects where id = '${PID}'`);
  assert.equal((await db.query('select 1 from forge_site_google')).rows.length, 0);
});

test('el navegador (authenticated) no ve las hojas ni la carpeta', async () => {
  const db = await world();
  await db.exec(`insert into forge_site_google (project_id, folder_id) values ('${PID}', 'F1')`);
  await db.exec(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${UID}","role":"authenticated"}', false)`);
  assert.equal((await db.query('select 1 from forge_site_google')).rows.length, 0);
});
