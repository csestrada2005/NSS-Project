import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Plan del cliente» (2026-11-03): la migración 20240137 contra un Postgres real. Lo importante: quién ve qué, y que el CLIENTE no vea lo interno.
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
create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, type text not null, title text not null, body text, payload jsonb, read boolean not null default false, created_at timestamptz not null default now());
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, amount numeric not null, status text not null,
  description text, invoice_number text, due_date date, created_at timestamptz not null default now());
alter table payments enable row level security;
create policy "payments: own" on payments for select using (auth.uid() = user_id);
create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), initial_prompt text, name text not null, created_at timestamptz not null default now());
create table forge_credit_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, project_id uuid, type text not null, amount_credits integer not null default 0, cost_usd numeric, created_at timestamptz not null default now());
alter table forge_credit_transactions enable row level security;
create policy "tx: own" on forge_credit_transactions for select using (auth.uid() = user_id);
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', scope_description text, timeline text, created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel',
  '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix', '20240136000000_crm_proposals', '20240137000000_crm_plan', '20240155000000_crm_other_services'];

async function world({ components } = {}) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    dev1: await u('d1@nebustudio.com', 'dev'), dev2: await u('d2@nebustudio.com', 'dev'), c1: await u('c1@gmail.com', 'cliente'), c2: await u('c2@gmail.com', 'cliente') };
  await db.exec(`begin;\n${CHAIN.map(mig).join('\n')}\ncommit;`);
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const mk = async (title = 'Oribela') => {
    const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, $2, 0, $3) returning id`, [U.v1.id, title, U.c1.id])).rows[0].id;
    if (components) await db.query(`insert into crm_proposals (deal_id, components) values ($1, $2)`, [deal, JSON.stringify(components)]);
    await db.query(`update deals set stage = 'closed_won', closed_at = now() where id = $1`, [deal]);
    const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
    await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev1.id, U.admin.id]);
    return gid;
  };
  const get = (who, gid) => q(who, 'select public.crm_plan_get($1) as p', [gid]).then((r) => r.rows[0].p);
  return { db, U, q, mk, get };
}
const item = (p, c) => p.items.find((i) => i.component === c);

test('PL1 ven el plan: admin, el dev y el vendedor del grupo, y el cliente del deal; otro dev, otro vendedor y otro cliente NO (null)', async () => {
  const w = await world();
  const gid = await w.mk();
  for (const [who, access] of [[w.U.admin, 'admin'], [w.U.dev1, 'dev'], [w.U.v1, 'vendedor'], [w.U.c1, 'client']]) assert.equal((await w.get(who, gid)).access, access, access);
  for (const who of [w.U.dev2, w.U.v2, w.U.c2]) assert.equal(await w.get(who, gid), null);
});

test('PL2 el plan nace de la propuesta: lo que no se vendió queda NO incluido; sin propuesta, todo APAGADO (20240155)', async () => {
  const w = await world({ components: { web: true, sistema: true, anuncios: false, mejoras: false, capacitacion: true } });
  const p = await w.get(w.U.admin, await w.mk());
  assert.deepEqual(p.items.map((i) => [i.component, i.included]), [['web', true], ['sistema', true], ['anuncios', false], ['mejoras', false], ['capacitacion', true]]);
  const w2 = await world();
  assert.ok((await w2.get(w2.U.admin, await w2.mk())).items.every((i) => !i.included));
});

test('PL3 el CLIENTE sólo ve lo vendido y NADA interno: sin proveedor, sin notas, sin ids, sin el proyecto de Wyrd; con sus fechas de sesiones y juntas', async () => {
  const w = await world({ components: { web: true, sistema: true, anuncios: false, mejoras: true, capacitacion: true } });
  const gid = await w.mk();
  await w.q(w.U.admin, `select public.crm_plan_set_item($1, 'web', true, 'pendiente', 'Agencia X', 'Detalle web')`, [gid]);
  await w.q(w.U.admin, `select public.crm_plan_add_entry($1, 'capacitacion', '2026-11-05', null, 'nota interna')`, [gid]);
  await w.q(w.U.admin, `select public.crm_plan_add_entry($1, 'reporte', '2026-11-06', null, 'otra nota interna')`, [gid]);
  await w.q(w.U.dev1, `select public.crm_plan_add_entry($1, 'mejoras', '2026-11-07', 2, 'secreto del dev')`, [gid]);
  const p = await w.get(w.U.c1, gid);
  assert.deepEqual(p.items.map((i) => i.component), ['web', 'sistema', 'mejoras', 'capacitacion']);        // sin anuncios
  assert.ok(p.items.every((i) => !('provider' in i)));
  assert.equal(item(p, 'web').detail, 'Detalle web');
  assert.equal(p.forge_project_id, null);
  assert.deepEqual(p.entries, [{ component: 'reporte', on_date: '2026-11-06' }, { component: 'capacitacion', on_date: '2026-11-05' }]);
  const raw = JSON.stringify(p);
  for (const secreto of ['Agencia X', 'nota interna', 'secreto del dev', 'otra nota']) assert.ok(!raw.includes(secreto), secreto);
  const admin = await w.get(w.U.admin, gid);
  assert.equal(item(admin, 'web').provider, 'Agencia X');
  assert.ok(admin.entries.some((e) => e.note === 'nota interna'));
});

test('PL4 el estado de web y sistema sale de Wyrd: por_iniciar → en_forge → publicado → listo (entregado, a mano)', async () => {
  const w = await world({ components: { web: true, sistema: true, anuncios: true, mejoras: true, capacitacion: true } });
  const gid = await w.mk();
  assert.equal(item(await w.get(w.U.admin, gid), 'web').state, 'por_iniciar');
  const fp = (await w.db.query(`insert into forge_projects (user_id, name) values ($1, 'Oribela') returning id`, [w.U.dev1.id])).rows[0].id;
  await w.db.query('insert into crm_project_links (group_id, forge_project_id) values ($1, $2)', [gid, fp]);
  let p = await w.get(w.U.admin, gid);
  assert.deepEqual([item(p, 'web').state, item(p, 'sistema').state, p.forge_project_id], ['en_forge', 'en_forge', fp]);
  assert.equal((await w.get(w.U.dev1, gid)).forge_project_id, fp);          // el dev lo necesita para abrirlo
  assert.equal((await w.get(w.U.v1, gid)).forge_project_id, null);          // el vendedor no
  await w.db.query('insert into crm_client_previews (group_id, forge_project_id, html, published_by) values ($1, $2, $3, $4)', [gid, fp, '<html/>', w.U.dev1.id]);
  assert.equal(item(await w.get(w.U.c1, gid), 'web').state, 'publicado');
  await w.q(w.U.admin, `select public.crm_plan_set_item($1, 'sistema', true, 'listo', null, null)`, [gid]);
  p = await w.get(w.U.c1, gid);
  assert.deepEqual([item(p, 'web').state, item(p, 'sistema').state], ['publicado', 'listo']);
});

test('PL5 escribir: sólo el admin cambia piezas, fecha de inicio y registra sesiones/juntas; el dev sólo registra y borra SUS horas de mejoras; vendedor y cliente nada', async () => {
  const w = await world();
  const gid = await w.mk();
  const set = (who) => w.q(who, `select public.crm_plan_set_item($1, 'anuncios', true, 'en_curso', 'Prov', 'x')`, [gid]);
  await set(w.U.admin);
  for (const who of [w.U.dev1, w.U.v1, w.U.c1, w.U.dev2]) await assert.rejects(set(who), /FORBIDDEN/);
  const add = (who, comp, hours = null) => w.q(who, `select public.crm_plan_add_entry($1, $2, null, $3, 'n') as id`, [gid, comp, hours]).then((r) => r.rows[0].id);
  const mine = await add(w.U.dev1, 'mejoras', 1.5);
  await assert.rejects(add(w.U.dev1, 'capacitacion'), /FORBIDDEN/);
  await assert.rejects(add(w.U.dev1, 'reporte'), /FORBIDDEN/);
  for (const who of [w.U.v1, w.U.c1, w.U.dev2]) await assert.rejects(add(who, 'mejoras', 1), /FORBIDDEN/);
  const adminEntry = await add(w.U.admin, 'mejoras', 2);
  await assert.rejects(w.q(w.U.dev1, 'select public.crm_plan_delete_entry($1)', [adminEntry]), /FORBIDDEN/);       // lo del admin no es suyo
  await w.q(w.U.dev1, 'select public.crm_plan_delete_entry($1)', [mine]);
  await assert.rejects(w.q(w.U.v1, 'select public.crm_plan_delete_entry($1)', [adminEntry]), /FORBIDDEN/);
  await w.q(w.U.admin, 'select public.crm_plan_delete_entry($1)', [adminEntry]);
  await assert.rejects(w.q(w.U.dev1, `select public.crm_plan_set_start($1, '2026-01-01')`, [gid]), /FORBIDDEN/);
  await w.q(w.U.admin, `select public.crm_plan_set_start($1, '2026-01-01')`, [gid]);
  assert.equal((await w.db.query('select count(*)::int as n from crm_plan_entries')).rows[0].n, 0);
});

test('PL6 horas de mejoras: suma sólo las del mes en curso (de 8); «Mes N» sale de la fecha de inicio; las horas deben ser > 0 y sólo en mejoras', async () => {
  const w = await world();
  const gid = await w.mk();
  await w.q(w.U.admin, `select public.crm_plan_set_start($1, (current_date - interval '65 days')::date)`, [gid]);
  await w.q(w.U.dev1, `select public.crm_plan_add_entry($1, 'mejoras', current_date, 3, 'a')`, [gid]);
  await w.q(w.U.dev1, `select public.crm_plan_add_entry($1, 'mejoras', current_date, 1.5, 'b')`, [gid]);
  await w.q(w.U.dev1, `select public.crm_plan_add_entry($1, 'mejoras', (current_date - interval '70 days')::date, 6, 'mes pasado')`, [gid]);
  const p = await w.get(w.U.c1, gid);
  assert.deepEqual([Number(p.hours_month), p.hours_bag, p.month], [4.5, 8, 3]);
  await assert.rejects(w.q(w.U.dev1, `select public.crm_plan_add_entry($1, 'mejoras', current_date, 0, 'x')`, [gid]));
  await assert.rejects(w.q(w.U.dev1, `select public.crm_plan_add_entry($1, 'mejoras', current_date, null, 'x')`, [gid]));
  await w.q(w.U.admin, `select public.crm_plan_add_entry($1, 'capacitacion', current_date, 2, 'sesión')`, [gid]);   // las horas se ignoran fuera de mejoras
  assert.equal((await w.db.query(`select hours from crm_plan_entries where component = 'capacitacion'`)).rows[0].hours, null);
  await assert.rejects(w.q(w.U.admin, `select public.crm_plan_set_item($1, 'nada', true, 'pendiente', null, null)`, [gid]), /BAD_COMPONENT/);
});

test('PL7 la lista: el admin ve todos los proyectos, el dev y el vendedor sólo los suyos, el cliente ninguno; sin datos internos', async () => {
  const w = await world();
  const g1 = await w.mk('Uno');
  const g2 = await w.mk('Dos');
  await w.db.query('delete from crm_group_members where group_id = $1 and profile_id = $2', [g2, w.U.dev1.id]);
  const names = async (who) => (await w.q(who, 'select public.crm_plan_summaries() as s')).rows[0].s.map((r) => r.name).sort();
  assert.deepEqual(await names(w.U.admin), ['Dos', 'Uno']);
  assert.deepEqual(await names(w.U.dev1), ['Uno']);
  assert.deepEqual(await names(w.U.v1), ['Dos', 'Uno']);      // el vendedor del deal es miembro de sus dos grupos
  assert.deepEqual(await names(w.U.v2), []);
  assert.deepEqual(await names(w.U.c1), []);
  const row = (await w.q(w.U.admin, 'select public.crm_plan_summaries() as s')).rows[0].s.find((r) => r.name === 'Uno');
  assert.deepEqual(Object.keys(row).sort(), ['group_id', 'items', 'month', 'name']);
  assert.deepEqual(Object.keys(row.items[0]).sort(), ['component', 'included', 'state']);
  assert.ok(g1 && g2);
});

test('PL8 las tablas NO se leen ni se escriben directo (sólo por las funciones)', async () => {
  const w = await world({ components: { web: true, sistema: true, anuncios: true, mejoras: true, capacitacion: true } });
  const gid = await w.mk();
  await w.get(w.U.admin, gid);                                   // crea el plan
  for (const who of [w.U.admin, w.U.dev1, w.U.c1]) {
    for (const t of ['crm_plans', 'crm_plan_items', 'crm_plan_entries']) {
      const rows = await w.q(who, `select * from ${t}`).then((r) => r.rows.length, () => 0);
      assert.equal(rows, 0, `${t} directo`);
    }
    assert.equal((await w.q(who, `update crm_plan_items set included = false`)).affectedRows ?? 0, 0);   // sin política: no toca nada
    await assert.rejects(w.q(who, `insert into crm_plan_entries (group_id, component, hours) values ($1, 'mejoras', 1)`, [gid]));
  }
  assert.equal((await w.db.query('select count(*)::int as n from crm_plan_items where included')).rows[0].n, 5);
  assert.equal((await w.db.query('select count(*)::int as n from crm_plan_entries')).rows[0].n, 0);
});

test('PL9 «otros servicios» (20240155): columnas opcionales, no aceptan montos negativos y no tocan la mensualidad', async () => {
  const w = await world();
  await w.mk();
  const d = (await w.db.query('select id from deals limit 1')).rows[0]?.id;
  assert.ok(d);
  const r = (await w.db.query('select other_services, other_quoted, other_monthly, monthly_amount from deals where id = $1', [d])).rows[0];
  assert.deepEqual([r.other_services, r.other_quoted, r.other_monthly], [null, null, null]);
  await w.db.query(`update deals set other_services = 'Branding', other_quoted = 30000, other_monthly = 10000 where id = $1`, [d]);
  assert.equal((await w.db.query('select monthly_amount from deals where id = $1', [d])).rows[0].monthly_amount, r.monthly_amount);
  await assert.rejects(w.db.query(`update deals set other_monthly = -1 where id = $1`, [d]));
});
