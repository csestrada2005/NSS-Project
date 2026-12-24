import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser, asAnon, rejected } from './pgHarness.js';

// BX1: la migración 20240179 contra un Postgres real. La llave cifrada solo la toca el servidor.
const mig = readFileSync(new URL('../supabase/migrations/20240179000000_forge_biubox_connections.sql', import.meta.url), 'utf8')
  + readFileSync(new URL('../supabase/migrations/20240180000000_forge_biubox_events.sql', import.meta.url), 'utf8');

async function world() {
  const db = await newDb();
  await db.exec('create table public.forge_projects (id uuid primary key default gen_random_uuid());');
  await db.exec(mig);
  await db.exec(mig);   // se puede aplicar dos veces
  const p = (await db.query('insert into public.forge_projects default values returning id')).rows[0].id;
  const u = (await db.query("insert into auth.users (email) values ('a@x.com') returning id")).rows[0].id;
  return { db, p, u };
}

test('el servidor guarda una conexión por sitio; borrar el sitio la borra', async () => {
  const { db, p } = await world();
  await db.query("insert into public.forge_biubox_connections (project_id, key_enc, permissions) values ($1, 'x', '{orders.create}')", [p]);
  assert.equal(await rejected(db, "insert into public.forge_biubox_connections (project_id, key_enc) values ($1, 'y')", [p]), true);   // una por sitio
  await db.query('delete from public.forge_projects where id = $1', [p]);
  assert.equal((await db.query('select 1 from public.forge_biubox_connections')).rows.length, 0);
});

test('ni un usuario con sesión ni un visitante leen o escriben la tabla', async () => {
  const { db, p, u } = await world();
  await db.query("insert into public.forge_biubox_connections (project_id, key_enc) values ($1, 'secreto')", [p]);
  const sel = 'select key_enc from public.forge_biubox_connections';
  assert.equal(await asUser(db, u, () => rejected(db, sel)), true);
  assert.equal(await asAnon(db, () => rejected(db, sel)), true);
  assert.equal(await asUser(db, u, () => rejected(db, "update public.forge_biubox_connections set key_enc = 'z'")), true);
  assert.equal(await asUser(db, u, () => rejected(db, 'select * from public.forge_biubox_events')), true);
  assert.equal(await asAnon(db, () => rejected(db, "insert into public.forge_biubox_events (project_id, event_id, type) values ($1, 'e', 't')", [p])), true);
});

test('BX2: un aviso se guarda una sola vez por sitio; las columnas nuevas empiezan vacías', async () => {
  const { db, p } = await world();
  await db.query("insert into public.forge_biubox_connections (project_id, key_enc) values ($1, 'x')", [p]);
  assert.deepEqual((await db.query('select webhook_secret_enc, last_event_at from public.forge_biubox_connections')).rows, [{ webhook_secret_enc: null, last_event_at: null }]);
  const ins = "insert into public.forge_biubox_events (project_id, event_id, type, number) values ($1, 'evt_1', 'order.shipped', 'PED-1')";
  await db.query(ins, [p]);
  assert.equal(await rejected(db, ins, [p]), true);
  await db.query('delete from public.forge_projects where id = $1', [p]);
  assert.equal((await db.query('select 1 from public.forge_biubox_events')).rows.length, 0);
});
