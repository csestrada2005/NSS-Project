import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// B7b-2 (2026-11-28): la migración 20240162 contra un Postgres real. Una fila por proyecto y tipo, valores fuera de lo permitido
// se rechazan, el upsert de «midiendo» deja las calificaciones anteriores, y un usuario con sesión (aun el dueño) no la lee.
const MIG = readFileSync(new URL('../supabase/migrations/20240162000000_forge_lighthouse.sql', import.meta.url), 'utf8');

test('forge_lighthouse: una fila por tipo, «midiendo» no borra lo de antes, y solo el servidor la lee', async () => {
  const db = await newDb();
  await db.exec('create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid);');
  await db.exec(MIG);
  const u = (await db.query("insert into auth.users (email) values ('a@example.com') returning id")).rows[0].id;
  const p = (await db.query('insert into forge_projects (user_id) values ($1) returning id', [u])).rows[0].id;
  await db.query("insert into forge_lighthouse (project_id, strategy, status, perf_score, measured_at) values ($1, 'mobile', 'done', 40, now())", [p]);
  // Lo que hace PostgREST con upsert(…, { onConflict: 'project_id,strategy' }): solo cambia las columnas mandadas.
  await db.query("insert into forge_lighthouse (project_id, strategy, status, error_code) values ($1, 'mobile', 'running', null) on conflict (project_id, strategy) do update set status = excluded.status, error_code = excluded.error_code", [p]);
  assert.deepEqual((await db.query('select status, perf_score from forge_lighthouse')).rows, [{ status: 'running', perf_score: 40 }]);
  await assert.rejects(db.query("insert into forge_lighthouse (project_id, strategy, status) values ($1, 'tablet', 'done')", [p]));
  await assert.rejects(db.query("insert into forge_lighthouse (project_id, strategy, status) values ($1, 'desktop', 'listo')", [p]));
  const seen = await asUser(db, u, () => db.query('select * from forge_lighthouse').then((r) => r.rows.length, () => 'rechazado'));
  assert.ok(seen === 0 || seen === 'rechazado');
  await db.query('delete from forge_projects where id = $1', [p]);
  assert.equal((await db.query('select count(*)::int n from forge_lighthouse')).rows[0].n, 0);
});

test('B9b: la columna issues (migración 20240164) se agrega sobre filas viejas y guarda la lista', async () => {
  const db = await newDb();
  await db.exec('create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid);');
  await db.exec(MIG);
  const p = (await db.query('insert into forge_projects default values returning id')).rows[0].id;
  await db.query("insert into forge_lighthouse (project_id, strategy, status, perf_score) values ($1, 'mobile', 'done', 47)", [p]);
  const MIG2 = readFileSync(new URL('../supabase/migrations/20240164000000_forge_lighthouse_issues.sql', import.meta.url), 'utf8');
  await db.exec(MIG2);
  await db.exec(MIG2);   // se puede correr dos veces
  assert.deepEqual((await db.query('select perf_score, issues from forge_lighthouse')).rows, [{ perf_score: 47, issues: null }]);
  await db.query("update forge_lighthouse set issues = $1 where project_id = $2", [JSON.stringify([{ id: 'button-name', items: [] }]), p]);
  assert.equal((await db.query('select issues from forge_lighthouse')).rows[0].issues[0].id, 'button-name');
});
