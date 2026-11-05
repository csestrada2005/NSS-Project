import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb } from './pgHarness.js';

// Solicitar junta (Conectores, bloque 2): la migración 20240147 contra un Postgres real.
// Sólo el servidor toca la tabla: con RLS prendido y sin políticas, el navegador (rol authenticated) no ve nada.
const sql = readFileSync(new URL('../supabase/migrations/20240147000000_crm_meetings.sql', import.meta.url), 'utf8');
const UID = '11111111-1111-1111-1111-111111111111';

async function world() {
  const db = await newDb();
  await db.exec(`create table profiles (id uuid primary key references auth.users(id), email text, role text);
    insert into auth.users (id) values ('${UID}'); insert into profiles (id, email, role) values ('${UID}', 'a@b.com', 'cliente');`);
  await db.exec(sql);
  await db.exec(`insert into crm_meetings (requested_by, topic, proposed_at) values ('${UID}', 'Revisar avance', now() + interval '2 days')`);
  return db;
}

test('la junta nace pendiente, de 30 min, y el estado sólo admite los 4 valores', async () => {
  const db = await world();
  const { rows } = await db.query('select status, duration_min, mail_sent from crm_meetings');
  assert.deepEqual(rows[0], { status: 'pending', duration_min: 30, mail_sent: false });
  await assert.rejects(db.exec(`update crm_meetings set status = 'raro'`));
  await assert.rejects(db.exec(`update crm_meetings set duration_min = 99`));
  await assert.rejects(db.exec(`insert into crm_meetings (requested_by, topic, proposed_at) values ('${UID}', 'ab', now())`)); // tema muy corto
  await db.exec(`update crm_meetings set status = 'confirming'`);
});

test('el navegador (authenticated) no ve ni escribe juntas', async () => {
  const db = await world();
  await db.exec(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${UID}","role":"authenticated"}', false)`);
  const { rows } = await db.query('select id from crm_meetings');
  assert.equal(rows.length, 0);
  await assert.rejects(db.exec(`insert into crm_meetings (requested_by, topic, proposed_at) values ('${UID}', 'Colada', now())`));
});
