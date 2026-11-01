import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 2a (2026-11-02): la migración 20240116 contra un Postgres real. `contacts` se arma como estaba ANTES
// (columnas leídas de la API de la DB principal) con políticas SUSTITUTAS (muy abiertas): pg_policies de `contacts` no se
// pudo leer desde aquí, y la migración borra las que haya, sean cuales sean. Mundos: vendedores v1/v2, admin, dev,
// marketing, finanzas, cliente (c@gmail.com) y alguien sin rol.
const MIGRATION = readFileSync(new URL('../supabase/migrations/20240116000000_crm_core.sql', import.meta.url), 'utf8');

const BEFORE = `
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;

create table profiles (id uuid primary key references auth.users(id), email text, role text);
alter table profiles enable row level security;
create policy "profiles: read" on profiles for select using (true);

create table contacts (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
  name text not null, email text, phone text, type text, status text, created_at timestamptz not null default now());
alter table contacts enable row level security;
create policy "staff all contacts" on contacts for all using (true) with check (true);
`;

async function world(applyMigration = true) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, role) values ($1, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    dev: await u('d@nebustudio.com', 'dev'), mkt: await u('m@nebustudio.com', 'marketing'), fin: await u('f@nebustudio.com', 'finanzas'),
    client: await u('c@gmail.com', 'cliente'), nobody: await u('x@gmail.com', null) };
  // Datos de ANTES de la migración: dos contactos de v1 (uno es la ficha del cliente) y uno de v2.
  await db.query(`insert into contacts (user_id, name, email, type) values ($1, 'Cafe Luna', 'luna@x.com', 'lead'), ($1, 'Cliente C', 'c@gmail.com', 'client'), ($2, 'Taller Z', 'z@x.com', 'lead')`, [U.v1.id, U.v2.id]);
  if (applyMigration) await db.exec(`begin;\n${MIGRATION}\ncommit;`);

  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const n = async (who, sql, params) => (await q(who, sql, params)).rows[0].n;
  const affected = async (who, sql, params) => (await q(who, sql, params)).affectedRows ?? 0;
  const fails = async (who, sql, params, re) => assert.rejects(() => q(who, sql, params), re);
  const poolLead = async (name = 'Lead libre') => (await db.query(`insert into contacts (user_id, name, in_pool) values ($1, $2, true) returning id`, [U.admin.id, name])).rows[0].id;
  return { db, U, as, q, n, affected, fails, poolLead };
}

test('ANTES de la migración: contactos abiertos (v2 lee los de v1) y no existe dueño', async () => {
  const w = await world(false);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from contacts'), 3);
  assert.equal((await w.db.query(`select 1 from information_schema.columns where table_name='contacts' and column_name='owner_id'`)).rows.length, 0);
});

test('M0 contactos de hoy: cada uno queda con su creador como dueño y ninguno cae al pozo; la ficha del cliente se conserva', async () => {
  const w = await world();
  const r = (await w.db.query(`select count(*) filter (where owner_id = user_id)::int mine, count(*) filter (where in_pool)::int pool, count(*)::int total from contacts`)).rows[0];
  assert.deepEqual(r, { mine: 3, pool: 0, total: 3 });
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from contacts'), 2);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from contacts'), 1);       // ya no lee los de v1
  assert.equal(await w.n(w.U.admin, 'select count(*)::int n from contacts'), 3);
  assert.equal(await w.n(w.U.dev, 'select count(*)::int n from contacts'), 3);
  assert.equal(await w.n(w.U.client, 'select count(*)::int n from contacts'), 1);   // sólo su ficha, por correo
  assert.equal((await w.q(w.U.client, 'select email from contacts')).rows[0].email, 'c@gmail.com');
  assert.equal(await w.n(w.U.nobody, 'select count(*)::int n from contacts'), 0);
  assert.equal(await w.n(w.U.fin, 'select count(*)::int n from contacts'), 0);
});

test('M1 pantalla vieja: un insert sólo con user_id deja al vendedor como dueño, fuera del pozo', async () => {
  const w = await world();
  const row = (await w.q(w.U.v1, `insert into contacts (user_id, name) values ($1, 'Nuevo') returning owner_id, in_pool`, [w.U.v1.id])).rows[0];
  assert.deepEqual(row, { owner_id: w.U.v1.id, in_pool: false });
  assert.equal(await w.n(w.U.v2, `select count(*)::int n from contacts where name = 'Nuevo'`), 0);
});

test('M2 pozo: los vendedores y el admin ven un lead libre; marketing, finanzas, cliente y sin rol no', async () => {
  const w = await world();
  const id = await w.poolLead();
  const sees = (who) => w.n(who, 'select count(*)::int n from contacts where id = $1', [id]);
  assert.equal(await sees(w.U.v1), 1);
  assert.equal(await sees(w.U.v2), 1);
  assert.equal(await sees(w.U.admin), 1);
  for (const who of [w.U.mkt, w.U.fin, w.U.client, w.U.nobody]) assert.equal(await sees(who), 0);
  assert.equal((await w.db.query('select owner_id from contacts where id = $1', [id])).rows[0].owner_id, null);
});

test('M3 tomar: v1 toma el lead, pasa a ser suyo y desaparece para v2; v2 ya no puede tomarlo (F)', async () => {
  const w = await world();
  const id = await w.poolLead();
  const got = (await w.q(w.U.v1, 'select * from claim_lead($1)', [id])).rows[0];
  assert.equal(got.owner_id, w.U.v1.id);
  assert.equal(got.in_pool, false);
  assert.ok(got.claimed_at);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from contacts where id = $1', [id]), 0);
  await w.fails(w.U.v2, 'select * from claim_lead($1)', [id], /lead_not_available/);
  await w.fails(w.U.v1, 'select * from claim_lead($1)', [id], /lead_not_available/);       // ni él mismo dos veces
});

test('M4 quien no es vendedor ni admin no puede tomar; un id inexistente falla', async () => {
  const w = await world();
  const id = await w.poolLead();
  for (const who of [w.U.mkt, w.U.dev, w.U.fin, w.U.client, w.U.nobody]) await w.fails(who, 'select * from claim_lead($1)', [id], /only sellers can take leads/);
  await w.fails(w.U.v1, `select * from claim_lead('00000000-0000-0000-0000-000000000000')`, [], /lead_not_available/);
  assert.equal((await w.db.query('select in_pool from contacts where id = $1', [id])).rows[0].in_pool, true);
});

test('M5 no hay atajos: nadie se asigna un lead por UPDATE ni cambia dueño, pozo o creador a mano', async () => {
  const w = await world();
  const id = await w.poolLead();
  assert.equal(await w.affected(w.U.v2, 'update contacts set owner_id = $2, in_pool = false where id = $1', [id, w.U.v2.id]), 0); // RLS: no es suyo
  const mine = (await w.db.query(`select id from contacts where name = 'Cafe Luna'`)).rows[0].id;
  await w.fails(w.U.v1, 'update contacts set owner_id = $2 where id = $1', [mine, w.U.v2.id], /can only be changed/);       // regalarlo a otro
  await w.fails(w.U.v1, 'update contacts set in_pool = true where id = $1', [mine], /can only be changed/);              // soltarlo a mano
  await w.fails(w.U.v1, 'update contacts set user_id = $2 where id = $1', [mine, w.U.v2.id], /can only be changed/);
  assert.equal(await w.affected(w.U.v1, `update contacts set phone = '555', status = 'contacted' where id = $1`, [mine]), 1);  // lo normal sí
});

test('M6 soltar: el dueño devuelve el lead al pozo y otro lo toma; el que no es dueño no puede soltarlo', async () => {
  const w = await world();
  const mine = (await w.db.query(`select id from contacts where name = 'Cafe Luna'`)).rows[0].id;
  await w.fails(w.U.v2, 'select * from release_lead($1)', [mine], /lead_not_releasable/);
  await w.q(w.U.v1, 'select * from release_lead($1)', [mine]);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from contacts where id = $1', [mine]), 1);
  assert.equal((await w.q(w.U.v2, 'select owner_id from claim_lead($1)', [mine])).rows[0].owner_id, w.U.v2.id);
});

test('M7 el admin reasigna directo; el servidor (sin sesión) también', async () => {
  const w = await world();
  const mine = (await w.db.query(`select id from contacts where name = 'Cafe Luna'`)).rows[0].id;
  assert.equal(await w.affected(w.U.admin, 'update contacts set owner_id = $2 where id = $1', [mine, w.U.v2.id]), 1);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from contacts where id = $1', [mine]), 1);
  await w.db.query('update contacts set owner_id = $2 where id = $1', [mine, w.U.v1.id]);
});

test('M8 crear: sólo el equipo comercial; no a nombre de otro; marketing puede traer leads al pozo', async () => {
  const w = await world();
  await w.fails(w.U.v1, `insert into contacts (user_id, name) values ($1, 'X')`, [w.U.v2.id], /row-level security/);
  await w.fails(w.U.client, `insert into contacts (user_id, name) values ($1, 'X')`, [w.U.client.id], /row-level security/);
  await w.fails(w.U.fin, `insert into contacts (user_id, name) values ($1, 'X')`, [w.U.fin.id], /row-level security/);
  const row = (await w.q(w.U.mkt, `insert into contacts (user_id, name, in_pool, company, project_summary, source) values ($1, 'Lead mkt', true, 'ACME', 'Sitio web', 'instagram') returning owner_id, in_pool`, [w.U.mkt.id])).rows[0];
  assert.deepEqual(row, { owner_id: null, in_pool: true });
  assert.equal(await w.n(w.U.v1, `select count(*)::int n from contacts where name = 'Lead mkt'`), 1);
});

test('M9 borrar: el dueño y el admin; otro vendedor no', async () => {
  const w = await world();
  const mine = (await w.db.query(`select id from contacts where name = 'Cafe Luna'`)).rows[0].id;
  assert.equal(await w.affected(w.U.v2, 'delete from contacts where id = $1', [mine]), 0);
  assert.equal(await w.affected(w.U.v1, 'delete from contacts where id = $1', [mine]), 1);
});

test('G1 grupos: sólo el admin crea y arma; el miembro lee y escribe; el ajeno no ve nada', async () => {
  const w = await world();
  const g = (await w.q(w.U.admin, `insert into crm_groups (name, created_by) values ('Cafe Luna', $1) returning id`, [w.U.admin.id])).rows[0].id;
  await w.q(w.U.admin, 'insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3), ($1, $4, $3)', [g, w.U.v1.id, w.U.admin.id, w.U.dev.id]);
  await w.fails(w.U.v1, `insert into crm_groups (name, created_by) values ('Mio', $1)`, [w.U.v1.id], /row-level security/);
  await w.fails(w.U.v1, 'insert into crm_group_members (group_id, profile_id) values ($1, $2)', [g, w.U.v2.id], /row-level security/);
  await w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'hola')`, [g, w.U.v1.id]);
  await w.q(w.U.dev, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'listo')`, [g, w.U.dev.id]);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from crm_group_messages'), 2);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from crm_groups'), 1);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from crm_group_members'), 2);
  for (const who of [w.U.v2, w.U.mkt, w.U.client, w.U.nobody]) {
    assert.equal(await w.n(who, 'select count(*)::int n from crm_groups'), 0);
    assert.equal(await w.n(who, 'select count(*)::int n from crm_group_messages'), 0);
    assert.equal(await w.n(who, 'select count(*)::int n from crm_group_members'), 0);
  }
  assert.equal(await w.n(w.U.admin, 'select count(*)::int n from crm_group_messages'), 2);
});

test('G2 mensajes: el ajeno no escribe, nadie firma como otro, nadie edita ni borra (salvo admin que borra)', async () => {
  const w = await world();
  const g = (await w.q(w.U.admin, `insert into crm_groups (name, created_by) values ('G', $1) returning id`, [w.U.admin.id])).rows[0].id;
  await w.q(w.U.admin, 'insert into crm_group_members (group_id, profile_id) values ($1, $2)', [g, w.U.v1.id]);
  await w.fails(w.U.v2, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'cuela')`, [g, w.U.v2.id], /row-level security/);
  await w.fails(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'soy v2')`, [g, w.U.v2.id], /row-level security/);
  await w.fails(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, '')`, [g, w.U.v1.id], /check/);
  await w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'hola')`, [g, w.U.v1.id]);
  assert.equal(await w.affected(w.U.v1, `update crm_group_messages set body = 'editado'`, []), 0);
  assert.equal(await w.affected(w.U.v1, 'delete from crm_group_messages', []), 0);
  assert.equal(await w.affected(w.U.admin, 'delete from crm_group_messages', []), 1);
});

test('T1 tareas: el admin manda a cualquiera; cada quien ve las suyas; el ajeno no ve nada', async () => {
  const w = await world();
  await w.q(w.U.admin, `insert into crm_tasks (title, created_by, assigned_to) values ('Llamar a Luna', $1, $2)`, [w.U.admin.id, w.U.v1.id]);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from crm_tasks'), 1);
  for (const who of [w.U.v2, w.U.dev, w.U.client, w.U.nobody]) assert.equal(await w.n(who, 'select count(*)::int n from crm_tasks'), 0);
  assert.equal(await w.n(w.U.admin, 'select count(*)::int n from crm_tasks'), 1);
  assert.equal(await w.affected(w.U.v1, `update crm_tasks set status = 'hecha', done_at = now()`, []), 1);
});

test('T2 tareas: cada rol anota las suyas, no manda a otros, no firma como otro, el cliente no anota', async () => {
  const w = await world();
  await w.q(w.U.v1, `insert into crm_tasks (title, created_by, assigned_to) values ('Follow up', $1, $1)`, [w.U.v1.id]);
  await w.fails(w.U.v1, `insert into crm_tasks (title, created_by, assigned_to) values ('Para v2', $1, $2)`, [w.U.v1.id, w.U.v2.id], /row-level security/);
  await w.fails(w.U.v1, `insert into crm_tasks (title, created_by, assigned_to) values ('Falso', $1, $1)`, [w.U.admin.id], /row-level security/);
  await w.fails(w.U.client, `insert into crm_tasks (title, created_by, assigned_to) values ('X', $1, $1)`, [w.U.client.id], /row-level security/);
  await w.fails(w.U.nobody, `insert into crm_tasks (title, created_by, assigned_to) values ('X', $1, $1)`, [w.U.nobody.id], /row-level security/);
});

test('T3 tareas: nadie fuera del admin reasigna ni cambia autor; borrar sólo las propias que se anotó; el admin todo', async () => {
  const w = await world();
  await w.q(w.U.admin, `insert into crm_tasks (title, created_by, assigned_to) values ('Del admin', $1, $2)`, [w.U.admin.id, w.U.v1.id]);
  await w.q(w.U.v1, `insert into crm_tasks (title, created_by, assigned_to) values ('Mia', $1, $1)`, [w.U.v1.id]);
  await w.fails(w.U.v1, `update crm_tasks set assigned_to = $1 where title = 'Del admin'`, [w.U.v2.id], /only be changed by an admin/);
  await w.fails(w.U.v1, `update crm_tasks set created_by = $1 where title = 'Del admin'`, [w.U.v1.id], /only be changed by an admin/);
  assert.equal(await w.affected(w.U.v1, `delete from crm_tasks where title = 'Del admin'`, []), 0);
  assert.equal(await w.affected(w.U.v1, `delete from crm_tasks where title = 'Mia'`, []), 1);
  assert.equal(await w.affected(w.U.admin, `update crm_tasks set assigned_to = $1 where title = 'Del admin'`, [w.U.v2.id]), 1);
  assert.equal(await w.affected(w.U.admin, `delete from crm_tasks`, []), 1);
});

test('P1 encuesta: cada quien la suya; el admin lee todas; el ajeno y el cliente no; edad fuera de rango se rechaza', async () => {
  const w = await world();
  await w.q(w.U.v1, `insert into member_profiles (profile_id, full_name, age, personality) values ($1, 'V Uno', 28, '{"tipo":"analitico"}')`, [w.U.v1.id]);
  await w.fails(w.U.v1, `insert into member_profiles (profile_id, full_name) values ($1, 'Falso')`, [w.U.v2.id], /row-level security/);
  await w.fails(w.U.client, `insert into member_profiles (profile_id, full_name) values ($1, 'C')`, [w.U.client.id], /row-level security/);
  await w.fails(w.U.v2, `insert into member_profiles (profile_id, age) values ($1, 5)`, [w.U.v2.id], /check/);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from member_profiles'), 1);
  for (const who of [w.U.v2, w.U.dev, w.U.client]) assert.equal(await w.n(who, 'select count(*)::int n from member_profiles'), 0);
  assert.equal(await w.n(w.U.admin, 'select count(*)::int n from member_profiles'), 1);
  assert.equal(await w.affected(w.U.v1, `update member_profiles set age = 29`, []), 1);
  assert.equal(await w.affected(w.U.v2, `update member_profiles set age = 99`, []), 0);
});

test('F anónimo (sin sesión) no ve nada de lo nuevo ni puede tomar leads', async () => {
  const w = await world();
  const id = await w.poolLead();
  for (const t of ['contacts', 'crm_groups', 'crm_group_members', 'crm_group_messages', 'crm_tasks', 'member_profiles']) {
    const n = await w.db.query('set role anon').then(() => w.db.query(`select count(*)::int n from ${t}`)).then((r) => r.rows[0].n, () => 0).finally(() => w.db.exec('reset role'));
    assert.equal(n, 0, t);
  }
  await w.db.exec('set role anon');
  await assert.rejects(() => w.db.query('select * from claim_lead($1)', [id]), /permission denied/);
  await w.db.exec('reset role');
});
