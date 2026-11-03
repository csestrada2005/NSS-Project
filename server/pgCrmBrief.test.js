import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Crear en Forge» bloques 1 y 2 (2026-11-03): crm_group_brief y crm_create_forge_project contra un Postgres real. El brief lleva alcance y plazos, NUNCA dinero.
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
alter table forge_projects enable row level security;
create policy "owner" on forge_projects for all using (auth.uid() = user_id);
create table forge_credit_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, project_id uuid, type text not null, amount_credits integer not null default 0, cost_usd numeric, created_at timestamptz not null default now());
alter table forge_credit_transactions enable row level security;
create policy "tx: own" on forge_credit_transactions for select using (auth.uid() = user_id);
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', scope_description text, timeline text, created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel', '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix', '20240132000000_crm_group_brief', '20240127000000_crm_project_credits', '20240133000000_crm_create_forge_project', '20240134000000_crm_dev_no_loose_projects', '20240135000000_crm_project_group'];

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin', 'Ana'), v1: await u('v1@nebustudio.com', 'vendedor', 'Vera'),
    dev1: await u('d1@nebustudio.com', 'dev', 'Dani'), dev2: await u('d2@nebustudio.com', 'dev', 'Dora'), c1: await u('c1@gmail.com', 'cliente', 'Cli Uno') };
  await db.exec(`begin;\n${CHAIN.map(mig).join('\n')}\ncommit;`);
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const mk = async (contact) => {
    const cid = contact ? (await db.query('insert into contacts (user_id, name, company) values ($1, $2, $3) returning id', [U.v1.id, contact[0], contact[1]])).rows[0].id : null;
    const deal = (await db.query(`insert into deals (user_id, contact_id, title, value, scope_description, timeline, deadline) values ($1, $2, 'Sitio Luna', 25000, 'Web con reservas', '6 semanas', '2026-12-15') returning id`, [U.v1.id, cid])).rows[0].id;
    await db.query(`update deals set stage = 'closed_won' where id = $1`, [deal]);
    return (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  };
  return { db, U, q, mk };
}
const brief = (w, who, gid) => w.q(who, 'select public.crm_group_brief($1) as b', [gid]).then((r) => r.rows[0].b);

test('B1 el dev del grupo ve compañía, alcance, plazos y fecha límite; el brief NO trae dinero', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  const b = await brief(w, w.U.dev1, gid);
  assert.deepEqual(b, { company: 'Luna SA', scope: 'Web con reservas', timeline: '6 semanas', deadline: '2026-12-15', forge_project_id: null });
  assert.ok(!JSON.stringify(b).includes('25000'));
});

test('B2 sin compañía usa el nombre del contacto; sin contacto, el título del deal', async () => {
  const w = await world();
  const g1 = await w.mk(['Lucía', '  ']);
  const g2 = await w.mk(null);
  assert.equal((await brief(w, w.U.admin, g1)).company, 'Lucía');
  assert.equal((await brief(w, w.U.admin, g2)).company, 'Sitio Luna');
});

test('B3 un dev que NO está en el grupo, el cliente y un vendedor ajeno reciben null', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  assert.equal(await brief(w, w.U.dev2, gid), null);
  assert.equal(await brief(w, w.U.c1, gid), null);
});

test('B4 forge_project_id: null = Por iniciar; con la liga de Finanzas = En Forge', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  assert.equal((await brief(w, w.U.dev1, gid)).forge_project_id, null);
  const fp = (await w.db.query(`insert into forge_projects (name) values ('Luna') returning id`)).rows[0].id;
  await w.db.query('insert into crm_project_links (group_id, forge_project_id) values ($1, $2)', [gid, fp]);
  assert.equal((await brief(w, w.U.dev1, gid)).forge_project_id, fp);
});

const create = (w, who, gid, name = 'Luna SA', prompt = 'Un sitio') => w.q(who, 'select public.crm_create_forge_project($1, $2, $3) as id', [gid, name, prompt]);

test('C1 el dev del grupo crea el proyecto: nace suyo, ligado, y el brief pasa a En Forge', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  const id = (await create(w, w.U.dev1, gid, '  Luna SA  ')).rows[0].id;
  const p = (await w.db.query('select user_id, name, initial_prompt from forge_projects where id = $1', [id])).rows[0];
  assert.deepEqual(p, { user_id: w.U.dev1.id, name: 'Luna SA', initial_prompt: 'Un sitio' });
  assert.equal((await w.db.query('select forge_project_id from crm_project_links where group_id = $1', [gid])).rows[0].forge_project_id, id);
  assert.equal((await brief(w, w.U.dev1, gid)).forge_project_id, id);
});

test('C2 segunda vez en el mismo grupo: ALREADY_LINKED y no queda un proyecto de más', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  await create(w, w.U.dev1, gid);
  await assert.rejects(create(w, w.U.dev1, gid), /ALREADY_LINKED/);
  assert.equal((await w.db.query('select count(*)::int as n from forge_projects')).rows[0].n, 1);
});

test('C3 dev ajeno, vendedor y cliente: FORBIDDEN; nombre vacío o de 121 letras: BAD_NAME; admin sí puede', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  for (const who of [w.U.dev2, w.U.v1, w.U.c1]) await assert.rejects(create(w, who, gid), /FORBIDDEN/);
  await assert.rejects(create(w, w.U.dev1, gid, '   '), /BAD_NAME/);
  await assert.rejects(create(w, w.U.dev1, gid, 'x'.repeat(121)), /BAD_NAME/);
  assert.equal((await w.db.query('select count(*)::int as n from forge_projects')).rows[0].n, 0);
  assert.ok((await create(w, w.U.admin, gid)).rows[0].id);
});

test('D1 candado: el dev NO inserta un proyecto suelto; admin y vendedor sí (la regla "owner" sigue igual)', async () => {
  const w = await world();
  const ins = (who) => w.q(who, `insert into forge_projects (user_id, name) values (${'$'}1, 'Suelto')`, [who.id]);
  await assert.rejects(ins(w.U.dev1), /row-level security/);
  await ins(w.U.admin);
  await ins(w.U.v1);
  assert.equal((await w.db.query('select count(*)::int as n from forge_projects')).rows[0].n, 2);
});

test('D2 el dev crea desde el grupo (la función sigue pudiendo) y recibe 4500 unidades = 15 USD; el admin no recibe cuota', async () => {
  const w = await world();
  const g1 = await w.mk(['Lucía', 'Luna SA']);
  const g2 = await w.mk(['Beto', 'Beto SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [g1, w.U.dev1.id, w.U.admin.id]);
  const id = (await create(w, w.U.dev1, g1)).rows[0].id;
  const c = (await w.db.query('select developer_id, granted, balance from crm_project_credits where project_id = $1', [id])).rows;
  assert.deepEqual(c, [{ developer_id: w.U.dev1.id, granted: 4500, balance: 4500 }]);
  assert.equal((await w.db.query('select delta from crm_credit_grants where project_id = $1', [id])).rows[0].delta, 4500);
  const id2 = (await create(w, w.U.admin, g2)).rows[0].id;
  assert.equal((await w.db.query('select count(*)::int as n from crm_project_credits where project_id = $1', [id2])).rows[0].n, 0);
});

const groupOf = (w, who, pid) => w.q(who, 'select public.crm_project_group($1) as g', [pid]).then((r) => r.rows[0].g);

test('E1 proyecto nacido de la tarjeta: el dev del grupo y el admin ven su grupo; dev ajeno, vendedor y cliente no; suelto = null', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  const id = (await create(w, w.U.dev1, gid)).rows[0].id;
  assert.equal(await groupOf(w, w.U.dev1, id), gid);
  assert.equal(await groupOf(w, w.U.admin, id), gid);
  for (const who of [w.U.dev2, w.U.c1]) assert.equal(await groupOf(w, who, id), null);
  const loose = (await w.db.query(`insert into forge_projects (user_id, name) values ($1, 'Suelto') returning id`, [w.U.admin.id])).rows[0].id;
  assert.equal(await groupOf(w, w.U.admin, loose), null);
});

test('E2 proyecto ligado sólo por publicación anterior (sin crm_project_links) también devuelve su grupo', async () => {
  const w = await world();
  const gid = await w.mk(['Lucía', 'Luna SA']);
  await w.db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, w.U.dev1.id, w.U.admin.id]);
  const pid = (await w.db.query(`insert into forge_projects (user_id, name) values ($1, 'Viejo') returning id`, [w.U.dev1.id])).rows[0].id;
  await w.db.query('insert into crm_client_previews (group_id, forge_project_id, html, published_by) values ($1, $2, $3, $4)', [gid, pid, '<html/>', w.U.dev1.id]);
  assert.equal(await groupOf(w, w.U.dev1, pid), gid);
});
