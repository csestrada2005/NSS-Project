import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asAnon, asUser, rejected } from './pgHarness.js';

// B7a (2026-11-27): la migración 20240161 contra un Postgres real. Lo que importa: +1 en una consulta (también en paralelo),
// solo proyectos static con el interruptor, y que nadie fuera del servidor pueda llamar la función ni leer la tabla.
const MIG = readFileSync(new URL('../supabase/migrations/20240161000000_forge_site_visits.sql', import.meta.url), 'utf8');

async function world() {
  const db = await newDb();
  await db.exec(`create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid, kind text not null default 'generated');`);
  await db.exec(MIG);
  const id = async (kind) => (await db.query('insert into forge_projects (kind) values ($1) returning id', [kind])).rows[0].id;
  return { db, site: await id('static'), gen: await id('generated') };
}
const hit = (db, p, path = '/', isNew = true, source = 'direct') =>
  db.query('select forge_count_visit($1, $2, $3, $4, $5) ok', [p, path, source, 'desktop', isNew]).then((r) => r.rows[0].ok);
const rows = async (db) => (await db.query('select path, source, views, visits from forge_site_visits order by path, source')).rows;

test('cuenta vistas y visitas nuevas por página y origen; el interruptor viene encendido', async () => {
  const { db, site } = await world();
  assert.equal(await hit(db, site), true);
  assert.equal(await hit(db, site, '/', false), true);
  assert.equal(await hit(db, site, '/menu.html', false, 'internal'), true);
  assert.deepEqual(await rows(db), [
    { path: '/', source: 'direct', views: 2, visits: 1 },
    { path: '/menu.html', source: 'internal', views: 1, visits: 0 },
  ]);
});

test('20 avisos a la vez: ninguno se pierde', async () => {
  const { db, site } = await world();
  await Promise.all(Array.from({ length: 20 }, () => hit(db, site)));
  assert.deepEqual(await rows(db), [{ path: '/', source: 'direct', views: 20, visits: 20 }]);
});

test('no cuenta: proyecto generado, inexistente o con el interruptor apagado', async () => {
  const { db, site, gen } = await world();
  assert.equal(await hit(db, gen), false);
  assert.equal(await hit(db, '00000000-0000-0000-0000-000000000000'), false);
  await db.query('update forge_projects set count_visits = false where id = $1', [site]);
  assert.equal(await hit(db, site), false);
  assert.deepEqual(await rows(db), []);
});

test('origen o página fuera de lo permitido: la base lo rechaza', async () => {
  const { db, site } = await world();
  await assert.rejects(hit(db, site, '/', true, 'hackeo'));
  await assert.rejects(hit(db, site, ''));
});

test('visitante sin sesión y usuario con sesión no pueden llamar la función ni leer la tabla', async () => {
  const { db, site } = await world();
  await hit(db, site);
  assert.ok(await asAnon(db, () => rejected(db, 'select forge_count_visit($1, $2, $3, $4, $5)', [site, '/', 'direct', 'desktop', true])));
  const u = (await db.query("insert into auth.users (email) values ('a@example.com') returning id")).rows[0].id;
  await db.query('update forge_projects set user_id = $1', [u]);
  assert.ok(await asUser(db, u, () => rejected(db, 'select forge_count_visit($1, $2, $3, $4, $5)', [site, '/', 'direct', 'desktop', true])));
  const seen = await asUser(db, u, () => db.query('select * from forge_site_visits'));
  assert.equal(seen.rows.length, 0);
});
