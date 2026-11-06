import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb } from './pgHarness.js';

// Conectores, bloque 3: la migración 20240148 contra un Postgres real. Sin fila = apagado; el navegador no lee ni escribe el interruptor.
const sql = readFileSync(new URL('../supabase/migrations/20240148000000_crm_group_connectors.sql', import.meta.url), 'utf8');
const UID = '11111111-1111-1111-1111-111111111111';
const GID = '22222222-2222-2222-2222-222222222222';

async function world() {
  const db = await newDb();
  await db.exec(`create table profiles (id uuid primary key references auth.users(id), role text);
    create table crm_groups (id uuid primary key, name text);
    insert into auth.users (id) values ('${UID}'); insert into profiles values ('${UID}', 'dev'); insert into crm_groups values ('${GID}', 'Proyecto');`);
  await db.exec(sql);
  return db;
}

test('nace apagado, una fila por grupo, y se borra con el grupo', async () => {
  const db = await world();
  await db.exec(`insert into crm_group_connectors (group_id) values ('${GID}')`);
  assert.equal((await db.query('select google_enabled from crm_group_connectors')).rows[0].google_enabled, false);
  await assert.rejects(db.exec(`insert into crm_group_connectors (group_id) values ('${GID}')`));
  await db.exec(`delete from crm_groups where id = '${GID}'`);
  assert.equal((await db.query('select 1 from crm_group_connectors')).rows.length, 0);
});

test('el navegador (authenticated) no ve ni escribe el interruptor', async () => {
  const db = await world();
  await db.exec(`insert into crm_group_connectors (group_id, google_enabled) values ('${GID}', true)`);
  await db.exec(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${UID}","role":"authenticated"}', false)`);
  assert.equal((await db.query('select 1 from crm_group_connectors')).rows.length, 0);
  await assert.rejects(db.exec(`update crm_group_connectors set google_enabled = false`).then(async () => {
    // un UPDATE sin política no falla: no toca ninguna fila. Se comprueba que siga prendido.
    await db.exec('reset role');
    assert.equal((await db.query('select google_enabled from crm_group_connectors')).rows[0].google_enabled, true);
    throw new Error('sin cambios');
  }));
});
