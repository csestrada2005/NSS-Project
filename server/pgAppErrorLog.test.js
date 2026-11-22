import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// B4: la migración 20240160 contra un Postgres real.
const mig = readFileSync(new URL('../supabase/migrations/20240160000000_app_error_log.sql', import.meta.url), 'utf8');

async function world() {
  const db = await newDb();
  await db.exec(mig);
  const user = (await db.query("insert into auth.users (email) values ('a@x.com') returning id")).rows[0].id;
  const report = (o = {}) => db.query('select public.report_app_error($1,$2,$3,$4,$5,$6,$7)',
    [o.area ?? 'wyrd', o.route ?? '/api/x', o.status ?? 500, o.message ?? 'boom', o.fp ?? 'fp1', o.user ?? null, null]);
  return { db, user, report };
}

test('el mismo error (misma huella) suma al contador: un solo renglón', async () => {
  const { db, report } = await world();
  for (let i = 0; i < 5; i++) await report();
  const { rows } = await db.query('select count, area from app_error_log');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].count, 5);
});

test('otra huella = otro renglón; al volver, un error atendido se reabre', async () => {
  const { db, report, user } = await world();
  await report({ fp: 'a' }); await report({ fp: 'b' });
  assert.equal((await db.query('select 1 from app_error_log')).rows.length, 2);
  await db.query("update app_error_log set resolved_at = now(), resolved_by = $1 where fingerprint = 'a'", [user]);
  await report({ fp: 'a' });
  assert.equal((await db.query("select resolved_at from app_error_log where fingerprint = 'a'")).rows[0].resolved_at, null);
});

test('al insertar se borran los renglones de más de 30 días', async () => {
  const { db, report } = await world();
  await report({ fp: 'viejo' });
  await db.query("update app_error_log set last_at = now() - interval '31 days' where fingerprint = 'viejo'");
  await report({ fp: 'nuevo' });
  const { rows } = await db.query('select fingerprint from app_error_log');
  assert.deepEqual(rows.map((r) => r.fingerprint), ['nuevo']);
});

test('área inválida y mensaje de más de 500 se rechazan o recortan', async () => {
  const { db, report } = await world();
  await assert.rejects(report({ area: 'otra' }));
  await report({ message: 'x'.repeat(900), fp: 'largo' });
  assert.equal((await db.query("select char_length(message) n from app_error_log where fingerprint = 'largo'")).rows[0].n, 500);
});

test('un usuario con sesión NO puede leer ni escribir la tabla ni llamar a la función', async () => {
  const { db, report, user } = await world();
  await report();
  await asUser(db, user, async () => {
    await assert.rejects(db.query('select * from app_error_log'), /permission denied/);
    await assert.rejects(db.query("insert into app_error_log (area, message, fingerprint) values ('wyrd','x','z')"), /permission denied/);
    await assert.rejects(db.query("select public.report_app_error('wyrd','/','500','x','z',null,null)"), /permission denied/);
  });
});
