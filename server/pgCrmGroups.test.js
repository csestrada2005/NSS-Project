import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM bloque 3a (2026-11-02): la migración 20240119 contra un Postgres real, ENCADENADA después de la 20240116 (grupos) y la
// 20240117 (deals y etapas), que son las que ya están aplicadas en la DB principal. Tablas de ANTES: profiles, contacts, deals,
// notifications (columnas leídas de la API de la DB principal). Usuarios: admin, v1, v2, finanzas, marketing, dev, cliente.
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
alter table notifications enable row level security;
create policy "notifications: own" on notifications for select using (auth.uid() = user_id);
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;

async function world({ withGeneral = true } = {}) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin', 'Ana Admin'), v1: await u('v1@nebustudio.com', 'vendedor', 'Vera'), v2: await u('v2@nebustudio.com', 'vendedor', 'Raúl'),
    fin: await u('f@nebustudio.com', 'finanzas', 'Fina'), mkt: await u('m@nebustudio.com', 'marketing', 'Marta'), dev: await u('d@nebustudio.com', 'dev', 'Dani'), client: await u('c@gmail.com', 'cliente', 'Cli') };
  const oldWon = (await db.query(`insert into deals (user_id, title, value, stage) values ($1, 'Viejo ganado', 900, 'closed_won') returning id`, [U.v1.id])).rows[0].id;
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240117000000_crm_deals')}\ncommit;`);
  if (withGeneral) await db.exec(`begin;\n${mig('20240119000000_crm_groups')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const n = async (who, sql, params) => (await q(who, sql, params)).rows[0].n;
  const newDeal = async (owner, stage = 'proposal', extra = '') => (await db.query(`insert into deals (user_id, title, value, stage ${extra ? ', monthly_amount' : ''}) values ($1, 'Sitio Luna', 25000, $2 ${extra ? ', ' + extra : ''}) returning id`, [owner.id, stage])).rows[0].id;
  const groupOf = async (dealId) => (await db.query('select id, name, kind from crm_groups where deal_id = $1', [dealId])).rows[0];
  const members = async (gid) => (await db.query('select profile_id from crm_group_members where group_id = $1', [gid])).rows.map((r) => r.profile_id).sort();
  return { db, U, q, n, newDeal, groupOf, members, oldWon };
}

test('G0 los deals ya ganados antes NO tienen grupo; existe «General» con todo el equipo menos el cliente', async () => {
  const w = await world();
  assert.equal(await w.groupOf(w.oldWon), undefined);
  const gen = (await w.db.query(`select id from crm_groups where kind = 'team' and name = 'General'`)).rows;
  assert.equal(gen.length, 1);
  assert.deepEqual(await w.members(gen[0].id), [w.U.admin.id, w.U.v1.id, w.U.v2.id, w.U.fin.id, w.U.mkt.id, w.U.dev.id].sort());
  assert.equal((await w.db.query(`select count(*)::int n from crm_group_messages where kind = 'system'`)).rows[0].n, 1);
});

test('G1 al ganar un deal se crea el grupo con vendedor + admin + finanzas, mensaje del sistema y aviso a cada uno', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v1);
  await w.q(w.U.v1, `update deals set stage = 'closed_won', monthly_amount = 2500 where id = $1`, [d]);
  const g = await w.groupOf(d);
  assert.deepEqual([g.name, g.kind], ['Sitio Luna', 'project']);
  assert.deepEqual(await w.members(g.id), [w.U.admin.id, w.U.v1.id, w.U.fin.id].sort());
  const msg = (await w.db.query(`select kind, author_id, body from crm_group_messages where group_id = $1`, [g.id])).rows;
  assert.equal(msg.length, 1);
  assert.deepEqual([msg[0].kind, msg[0].author_id], ['system', null]);
  assert.match(msg[0].body, /Deal ganado: "Sitio Luna" por \$25,000/);
  const notes = (await w.db.query(`select user_id, payload->>'group_id' gid from notifications where type = 'group_created'`)).rows;
  assert.deepEqual(notes.map((x) => x.user_id).sort(), [w.U.admin.id, w.U.v1.id, w.U.fin.id].sort());
  assert.ok(notes.every((x) => x.gid === g.id));
});

test('G2 quién lo ve: miembros sí; otro vendedor, marketing, dev y cliente no; el admin ve todo', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v1);
  await w.db.query(`update deals set stage = 'closed_won' where id = $1`, [d]);
  const g = await w.groupOf(d);
  const sees = (who) => w.n(who, 'select count(*)::int n from crm_group_messages where group_id = $1', [g.id]);
  for (const who of [w.U.v1, w.U.fin, w.U.admin]) assert.equal(await sees(who), 1);
  for (const who of [w.U.v2, w.U.mkt, w.U.dev, w.U.client]) assert.equal(await sees(who), 0);
  assert.equal(await w.n(w.U.v2, 'select count(*)::int n from crm_groups where deal_id = $1', [d]), 0);
});

test('G3 sin duplicados: reabrir y volver a ganar no crea otro grupo; perder o un deal que no se gana no crean grupo; uno insertado ya ganado sí', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v1);
  for (const s of ['closed_won', 'negotiation', 'closed_won']) await w.db.query(`update deals set stage = $2 where id = $1`, [d, s]);
  assert.equal((await w.db.query('select count(*)::int n from crm_groups where deal_id = $1', [d])).rows[0].n, 1);
  const lost = await w.newDeal(w.U.v1, 'closed_lost');
  const open = await w.newDeal(w.U.v1, 'negotiation');
  assert.equal(await w.groupOf(lost), undefined);
  assert.equal(await w.groupOf(open), undefined);
  assert.ok(await w.groupOf(await w.newDeal(w.U.v2, 'closed_won')));
});

test('G4 el servidor (sin sesión, como el pago del anticipo) también crea el grupo', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v2);
  await w.db.query(`update deals set stage = 'closed_won', status = 'closed_won' where id = $1`, [d]);
  const g = await w.groupOf(d);
  assert.ok(g);
  assert.ok((await w.members(g.id)).includes(w.U.v2.id));
});

test('G5 el admin agrega al desarrollador: recibe aviso, y desde ahí lee y escribe; un vendedor no agrega a nadie', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v1);
  await w.db.query(`update deals set stage = 'closed_won' where id = $1`, [d]);
  const g = await w.groupOf(d);
  await assert.rejects(() => w.q(w.U.v1, 'insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [g.id, w.U.dev.id, w.U.v1.id]), /row-level security/);
  await w.q(w.U.admin, 'insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [g.id, w.U.dev.id, w.U.admin.id]);
  assert.equal((await w.db.query(`select count(*)::int n from notifications where type = 'group_added' and user_id = $1`, [w.U.dev.id])).rows[0].n, 1);
  await w.q(w.U.dev, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'Listo para arrancar')`, [g.id, w.U.dev.id]);
  assert.equal(await w.n(w.U.v1, 'select count(*)::int n from crm_group_messages where group_id = $1', [g.id]), 2);
});

test('G6 mensajes: nadie escribe como «sistema» ni firma como otro; el ajeno no escribe', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v1);
  await w.db.query(`update deals set stage = 'closed_won' where id = $1`, [d]);
  const g = (await w.groupOf(d)).id;
  await assert.rejects(() => w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, kind, body) values ($1, null, 'system', 'Aviso falso')`, [g]), /row-level security|check/);
  await assert.rejects(() => w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, kind, body) values ($1, $2, 'system', 'Aviso falso')`, [g, w.U.v1.id]), /row-level security/);
  await assert.rejects(() => w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'Soy otro')`, [g, w.U.v2.id]), /row-level security/);
  await assert.rejects(() => w.q(w.U.v2, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'Cuelo')`, [g, w.U.v2.id]), /row-level security/);
  await w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'https://nebu.mx hola')`, [g, w.U.v1.id]);
});

test('G7 no leídos: el aviso del sistema cuenta; marcar leído lo limpia; lo propio no cuenta; lo ajeno sí', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v1);
  await w.db.query(`update deals set stage = 'closed_won' where id = $1`, [d]);
  const g = (await w.groupOf(d)).id;
  await w.db.query(`update crm_group_members set last_read_at = now() - interval '1 minute'`);   // el aviso del sistema es anterior a «ahora»
  const unread = async (who) => (await w.q(who, 'select unread from crm_unread_counts() where group_id = $1', [g])).rows[0]?.unread;
  assert.equal(await unread(w.U.v1), 1);
  await w.q(w.U.v1, 'select crm_mark_read($1)', [g]);
  assert.equal(await unread(w.U.v1), 0);
  await w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'mio')`, [g, w.U.v1.id]);
  assert.equal(await unread(w.U.v1), 0);
  await w.q(w.U.fin, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'del otro')`, [g, w.U.fin.id]);
  assert.equal(await unread(w.U.v1), 1);
  assert.equal(await unread(w.U.v2), undefined);                                   // v2 no es miembro: no hay fila
  await w.q(w.U.v2, 'select crm_mark_read($1)', [g]);                              // marcar leído un grupo ajeno no hace nada ni falla
});

test('G8 nombres: un miembro ve quiénes son los demás; uno ajeno no ve a nadie; el admin ve cualquier grupo', async () => {
  const w = await world();
  const d = await w.newDeal(w.U.v1);
  await w.db.query(`update deals set stage = 'closed_won' where id = $1`, [d]);
  const g = (await w.groupOf(d)).id;
  const names = async (who) => (await w.q(who, 'select full_name from crm_group_people($1) order by full_name', [g])).rows.map((r) => r.full_name);
  assert.deepEqual(await names(w.U.v1), ['Ana Admin', 'Fina', 'Vera']);
  assert.deepEqual(await names(w.U.v2), []);
  assert.deepEqual(await names(w.U.client), []);
  assert.deepEqual(await names(w.U.admin), ['Ana Admin', 'Fina', 'Vera']);
});

test('G9 quien recibe un rol de equipo entra solo a «General»; un cliente no; no se duplica', async () => {
  const w = await world();
  const gen = (await w.db.query(`select id from crm_groups where name = 'General'`)).rows[0].id;
  const newbie = (await w.db.query(`insert into auth.users (email) values ('n@nebustudio.com') returning id`)).rows[0].id;
  await w.db.query(`insert into profiles (id, email, role) values ($1, 'n@nebustudio.com', null)`, [newbie]);
  assert.ok(!(await w.members(gen)).includes(newbie));
  await w.db.query(`update profiles set role = 'marketing' where id = $1`, [newbie]);
  await w.db.query(`update profiles set role = 'disenadora' where id = $1`, [newbie]);
  assert.equal((await w.members(gen)).filter((x) => x === newbie).length, 1);
  const cli2 = (await w.db.query(`insert into auth.users (email) values ('c2@gmail.com') returning id`)).rows[0].id;
  await w.db.query(`insert into profiles (id, email, role) values ($1, 'c2@gmail.com', 'cliente')`, [cli2]);
  assert.ok(!(await w.members(gen)).includes(cli2));
});

test('G10 el cliente no entra a ningún grupo; no se puede crear un segundo «General»', async () => {
  const w = await world();
  assert.equal(await w.n(w.U.client, 'select count(*)::int n from crm_groups'), 0);
  await assert.rejects(() => w.db.query(`insert into crm_groups (name, kind, created_by) values ('General', 'team', $1)`, [w.U.admin.id]), /unique|duplicate/);
});
