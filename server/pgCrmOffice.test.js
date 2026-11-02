import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM Oficina virtual (2026-11-02): la migración 20240129 contra un Postgres real, encadenada después de la 20240116.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');

const BEFORE = `
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
create table profiles (id uuid primary key references auth.users(id), email text, full_name text, role text, created_at timestamptz not null default now());
alter table profiles enable row level security;
create policy "profiles: own read" on profiles for select using (auth.uid() = id);
create table contacts (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), name text not null, email text, phone text, type text, status text, created_at timestamptz not null default now());
create table forge_projects (id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz not null default now());
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name ?? email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin', 'Ana'), dev1: await u('d1@nebustudio.com', 'dev', 'Dani'), dev2: await u('d2@nebustudio.com', 'dev', 'Dora'),
    v1: await u('v@nebustudio.com', 'vendedor', 'Vera'), c1: await u('c@gmail.com', 'cliente', 'Cli'), nobody: await u('n@gmail.com', null, 'Sin rol') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240129000000_crm_office')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const P = (await db.query(`insert into forge_projects (name) values ('luna-web') returning id`)).rows[0].id;
  const ping = (who, kind, project = null, section = null) => q(who, 'select crm_ping($1, $2, $3)', [kind, project, section]);
  const sessions = async (who) => (await db.query('select kind, forge_project_id, section, extract(epoch from (last_ping - started_at))::int secs from crm_work_sessions where user_id = $1 order by started_at', [who.id])).rows;
  const hours = async (who, from = '2000-01-01', to = '2100-01-01') => (await q(who, 'select crm_office_hours($1, $2) h', [from, to])).rows[0].h;
  const now = async (who) => (await q(who, 'select crm_office_now() n')).rows[0].n;
  return { db, U, q, P, ping, sessions, hours, now };
}

test('O1 avisos seguidos en el mismo lugar son UNA sesión; cambiar de lugar abre otra; un hueco largo también', async () => {
  const w = await world();
  await w.ping(w.U.dev1, 'studio', w.P);
  await w.db.query(`update crm_work_sessions set started_at = now() - interval '2 minutes', last_ping = now() - interval '1 minute'`);
  await w.ping(w.U.dev1, 'studio', w.P);
  let s = await w.sessions(w.U.dev1);
  assert.deepEqual([s.length, s[0].kind, s[0].forge_project_id], [1, 'studio', w.P]);
  assert.ok(s[0].secs >= 119 && s[0].secs <= 121, `secs=${s[0].secs}`);            // 2 min desde el inicio hasta ahora
  await w.ping(w.U.dev1, 'crm', null, 'leads');                                      // otro lugar
  await w.ping(w.U.dev1, 'crm', null, 'leads');                                      // mismo lugar: se une
  s = await w.sessions(w.U.dev1);
  assert.deepEqual(s.map((x) => [x.kind, x.section]), [['studio', null], ['crm', 'leads']]);
  await w.db.query(`update crm_work_sessions set started_at = now() - interval '10 minutes', last_ping = now() - interval '5 minutes' where kind = 'crm'`);
  await w.ping(w.U.dev1, 'crm', null, 'leads');                                      // hueco de 5 min: sesión nueva
  assert.equal((await w.sessions(w.U.dev1)).length, 3);
});

test('O2 clientes y gente sin rol no se miden y no truena; un tipo inválido se rechaza; el proyecto sólo cuenta en studio', async () => {
  const w = await world();
  await w.ping(w.U.c1, 'crm', null, 'portal');
  await w.ping(w.U.nobody, 'crm', null, 'inicio');
  assert.equal((await w.db.query('select count(*)::int n from crm_work_sessions')).rows[0].n, 0);
  await assert.rejects(w.ping(w.U.dev1, 'otra-cosa'));
  await w.ping(w.U.dev1, 'crm', w.P, 'x'.repeat(200));                              // el proyecto se ignora en crm; la sección se recorta
  const s = (await w.db.query('select forge_project_id, section from crm_work_sessions')).rows[0];
  assert.deepEqual([s.forge_project_id, s.section.length], [null, 60]);
});

test('O3 «Ahora»: todo el equipo ve quién está y dónde (con el nombre del proyecto); el cliente no; quien se fue hace >3 min no aparece', async () => {
  const w = await world();
  await w.ping(w.U.dev1, 'studio', w.P);
  await w.ping(w.U.v1, 'crm', null, 'leads');
  await w.ping(w.U.dev2, 'crm', null, 'groups');
  await w.db.query(`update crm_work_sessions set last_ping = now() - interval '4 minutes', started_at = now() - interval '5 minutes' where user_id = $1`, [w.U.dev2.id]);
  for (const who of [w.U.admin, w.U.v1, w.U.dev1]) {
    const n = await w.now(who);
    assert.deepEqual(n.map((x) => x.name).sort(), ['Dani', 'Vera'], who.email);
    assert.equal(n.find((x) => x.name === 'Dani').project_name, 'luna-web');
    assert.equal(n.find((x) => x.name === 'Vera').section, 'leads');
  }
  await assert.rejects(w.q(w.U.c1, 'select crm_office_now()'));
  await assert.rejects(w.q(w.U.nobody, 'select crm_office_now()'));
});

test('O4 «Ahora» muestra sólo la sesión más reciente de cada persona (dos pestañas no la duplican)', async () => {
  const w = await world();
  await w.ping(w.U.dev1, 'crm', null, 'leads');
  await w.ping(w.U.dev1, 'studio', w.P);
  const n = await w.now(w.U.admin);
  assert.deepEqual([n.length, n[0].kind], [1, 'studio']);
});

test('O5 horas: el admin ve a todos; cada quien sólo las suyas; el cliente nada; agrupadas por lugar', async () => {
  const w = await world();
  await w.db.query(`insert into crm_work_sessions (user_id, kind, forge_project_id, started_at, last_ping) values ($1, 'studio', $2, now() - interval '3 hours', now() - interval '2 hours')`, [w.U.dev1.id, w.P]);
  await w.db.query(`insert into crm_work_sessions (user_id, kind, section, started_at, last_ping) values ($1, 'crm', 'leads', now() - interval '90 minutes', now() - interval '60 minutes')`, [w.U.dev1.id]);
  await w.db.query(`insert into crm_work_sessions (user_id, kind, section, started_at, last_ping) values ($1, 'crm', 'leads', now() - interval '30 minutes', now() - interval '15 minutes')`, [w.U.v1.id]);
  const all = await w.hours(w.U.admin);
  const sum = (rows, name) => rows.filter((r) => r.name === name).reduce((a, r) => a + Number(r.seconds), 0);
  assert.deepEqual([sum(all, 'Dani'), sum(all, 'Vera')], [3600 + 1800, 900]);
  const dani = all.find((r) => r.name === 'Dani' && r.kind === 'studio');
  assert.deepEqual([dani.project_name, Number(dani.seconds)], ['luna-web', 3600]);
  assert.deepEqual((await w.hours(w.U.dev1)).map((r) => r.name), ['Dani', 'Dani']);        // sólo lo suyo
  assert.deepEqual((await w.hours(w.U.v1)).map((r) => r.name), ['Vera']);
  assert.deepEqual(await w.hours(w.U.dev2), []);
  await assert.rejects(w.hours(w.U.c1));
});

test('O6 el rango de fechas filtra; sesiones de cero segundos no estorban', async () => {
  const w = await world();
  await w.db.query(`insert into crm_work_sessions (user_id, kind, section, started_at, last_ping) values ($1, 'crm', 'tasks', now() - interval '40 days', now() - interval '40 days' + interval '10 minutes')`, [w.U.dev1.id]);
  await w.ping(w.U.dev1, 'crm', null, 'inicio');                                           // 0 segundos
  const rows = await w.hours(w.U.admin, new Date(Date.now() - 50 * 864e5).toISOString().slice(0, 10), new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  assert.deepEqual(rows.map((r) => [r.section, Number(r.seconds)]), [['tasks', 600]]);
  assert.deepEqual(await w.hours(w.U.admin, '2000-01-01', '2000-01-02'), []);
});

test('O7 retención: lo de más de 90 días pasa a totales por día y se borra, sin perder ni duplicar horas; sólo el admin la corre', async () => {
  const w = await world();
  await w.db.query(`insert into crm_work_sessions (user_id, kind, section, started_at, last_ping) values
    ($1, 'crm', 'leads', now() - interval '100 days', now() - interval '100 days' + interval '30 minutes'),
    ($1, 'crm', 'leads', now() - interval '100 days' + interval '2 hours', now() - interval '100 days' + interval '2 hours 10 minutes')`, [w.U.dev1.id]);
  await w.ping(w.U.dev1, 'crm', null, 'leads');                                            // reciente: se conserva
  const before = (await w.hours(w.U.admin)).reduce((a, r) => a + Number(r.seconds), 0);
  assert.equal(before, 1800 + 600);
  for (const who of [w.U.dev1, w.U.v1, w.U.c1]) await assert.rejects(w.q(who, 'select crm_work_rollup()'), who.email);
  await assert.rejects(w.q(w.U.admin, 'select crm_work_rollup(10)'));                       // no menos de 30 días
  const removed = (await w.q(w.U.admin, 'select crm_work_rollup() n')).rows[0].n;
  assert.equal(removed, 2);
  assert.equal((await w.db.query('select count(*)::int n from crm_work_sessions')).rows[0].n, 1);
  assert.equal((await w.hours(w.U.admin)).reduce((a, r) => a + Number(r.seconds), 0), before);   // mismas horas, ahora desde los totales
  assert.equal((await w.q(w.U.admin, 'select crm_work_rollup() n')).rows[0].n, 0);               // repetirla no duplica
  assert.equal((await w.hours(w.U.admin)).reduce((a, r) => a + Number(r.seconds), 0), before);
});

test('O8 nadie escribe sesiones ni totales a mano; cada quien lee sólo las suyas (el admin todas)', async () => {
  const w = await world();
  await w.ping(w.U.dev1, 'crm', null, 'leads');
  await w.ping(w.U.v1, 'crm', null, 'leads');
  await assert.rejects(w.q(w.U.dev1, `insert into crm_work_sessions (user_id, kind) values ($1, 'crm')`, [w.U.dev1.id]));
  assert.equal((await w.q(w.U.dev1, `update crm_work_sessions set last_ping = now() + interval '999 hours' returning 1`)).rows.length, 0);
  assert.equal((await w.q(w.U.dev1, 'delete from crm_work_sessions returning 1')).rows.length, 0);
  await assert.rejects(w.q(w.U.admin, `insert into crm_work_daily (user_id, day, kind, context_key, seconds) values ($1, current_date, 'crm', 'x', 99999)`, [w.U.dev1.id]));
  assert.equal((await w.q(w.U.dev1, 'select * from crm_work_sessions')).rows.length, 1);
  assert.equal((await w.q(w.U.admin, 'select * from crm_work_sessions')).rows.length, 2);
  assert.equal((await w.q(w.U.c1, 'select * from crm_work_sessions')).rows.length, 0);
});
