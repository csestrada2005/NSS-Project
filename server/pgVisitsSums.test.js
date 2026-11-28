import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asAnon, asUser, rejected } from './pgHarness.js';

// B7c (2026-11-28): migración 20240163 contra un Postgres real. Lo que importa: con más de 1,000 renglones (el tope de Supabase por
// consulta) los totales salen completos, las sumas cuadran por día / página / origen / aparato, y solo el servidor puede llamarlas.
const MIG = (f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8');

async function world() {
  const db = await newDb();
  await db.exec(`create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid, kind text not null default 'static');`);
  await db.exec(MIG('20240161000000_forge_site_visits.sql'));
  await db.exec(MIG('20240163000000_forge_visits_sums.sql'));
  const id = async () => (await db.query('insert into forge_projects default values returning id')).rows[0].id;
  return { db, a: await id(), b: await id() };
}

test('1,500 renglones: la base suma todo (día, página, origen, aparato) y da el primer día', async () => {
  const { db, a, b } = await world();
  // 30 días × 50 páginas = 1,500 renglones; cada uno 2 vistas y 1 visita. Del 1 al 30 nov 2026.
  await db.query(`insert into forge_site_visits (project_id, day, path, source, device, views, visits)
    select $1, date '2026-11-01' + d, '/p' || lpad(p::text, 2, '0'), case when p % 2 = 0 then 'direct' else 'search' end, 'desktop', 2, 1
    from generate_series(0, 29) d, generate_series(1, 50) p`, [a]);
  await db.query(`insert into forge_site_visits (project_id, day, path, source, device, views, visits) values ($1, '2026-11-10', '/', 'social', 'mobile', 9, 9)`, [b]);
  const s = (await db.query('select forge_visits_summary($1, $2, $3) s', [a, '2026-11-01', '2026-11-30'])).rows[0].s;
  assert.equal(s.since, '2026-11-01');
  assert.equal(s.days.length, 30);
  assert.equal(s.days.reduce((n, d) => n + d.views, 0), 3000);
  assert.equal(s.days.reduce((n, d) => n + d.visits, 0), 1500);
  assert.deepEqual(s.days[0], { day: '2026-11-01', visits: 50, views: 100 });
  assert.equal(s.pages.length, 50);
  assert.deepEqual(s.pages[0], { path: '/p01', visits: 30, views: 60 });
  assert.deepEqual(s.sources, { direct: 750, search: 750 });
  assert.deepEqual(s.devices, { desktop: 1500 });
  // Rango sin datos: listas vacías, pero «desde» sigue diciendo el primer día.
  const none = (await db.query('select forge_visits_summary($1, $2, $3) s', [a, '2026-10-01', '2026-10-15'])).rows[0].s;
  assert.deepEqual(none, { since: '2026-11-01', days: [], pages: [], sources: {}, devices: {} });

  // Resumen de sitios: periodo actual 16–30 nov, anterior 1–15 nov.
  const o = (await db.query('select * from forge_sites_overview($1, $2, $3) order by views desc', ['2026-11-01', '2026-11-16', '2026-11-30'])).rows;
  assert.deepEqual(o.find((r) => r.project_id === a), { project_id: a, visits: 750, views: 1500, prev_visits: 750, prev_views: 1500 });
  assert.deepEqual(o.find((r) => r.project_id === b), { project_id: b, visits: 0, views: 0, prev_visits: 9, prev_views: 9 });
});

test('visitante sin sesión y usuario con sesión no pueden llamar las funciones', async () => {
  const { db, a } = await world();
  assert.ok(await asAnon(db, () => rejected(db, 'select forge_visits_summary($1, $2, $3)', [a, '2026-11-01', '2026-11-30'])));
  const u = (await db.query("insert into auth.users (email) values ('a@example.com') returning id")).rows[0].id;
  assert.ok(await asUser(db, u, () => rejected(db, 'select forge_visits_summary($1, $2, $3)', [a, '2026-11-01', '2026-11-30'])));
  assert.ok(await asUser(db, u, () => rejected(db, 'select * from forge_sites_overview($1, $2, $3)', ['2026-11-01', '2026-11-16', '2026-11-30'])));
});
