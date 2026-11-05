import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Corregir errores», bloque 2 (cliente), 2026-11-05: la migración 20240142 contra un Postgres real.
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
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, recipient_profile_id uuid, deal_id uuid, amount numeric not null, status text not null,
  description text, invoice_number text, due_date date, created_at timestamptz not null default now());
alter table payments enable row level security;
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
  '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix', '20240131000000_crm_charges', '20240136000000_crm_proposals',
  '20240139000000_crm_transfers', '20240140000000_crm_invoice', '20240142000000_crm_client_corrections'];

async function world({ scheme = 'contado', total = 1000, client = true } = {}) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    dev: await u('d@nebustudio.com', 'dev'), c1: await u('c1@gmail.com', 'cliente'), c2: await u('c2@gmail.com', 'cliente') };
  await db.exec(['begin;', ...CHAIN.map(mig), 'commit;'].join(String.fromCharCode(10)));
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, 'Sitio Luna', 0, $2) returning id`, [U.v1.id, client ? U.c1.id : null])).rows[0].id;
  if (scheme) await db.query(`insert into crm_proposals (deal_id, won_scheme, won_price, won_total) values ($1, $2, 'promo', $3)`, [deal, scheme, total]);
  await db.query(`update deals set stage = 'closed_won', closed_at = now() where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev.id, U.admin.id]);
  const charges = async () => (await db.query('select * from crm_charges where group_id = $1 order by due_date, amount', [gid])).rows;
  return { db, U, q, gid, charges };
}
const forbidden = (p) => assert.rejects(p, /FORBIDDEN/);

const request = async (w, who = w.U.c1, body = 'Cambia el logo') => (await w.q(who, 'insert into crm_change_requests (group_id, author_id, body) values ($1, $2, $3) returning id', [w.gid, who.id, body])).rows[0].id;

test('petición de cambio: el autor la edita (queda editada) y la cancela mientras nadie publicó un avance después', async () => {
  const w = await world();
  const id = await request(w);
  const r = await w.q(w.U.c1, `update crm_change_requests set body = 'Cambia el logo a rojo' where id = $1 returning body, edited_at`, [id]);
  assert.equal(r.rows[0].body, 'Cambia el logo a rojo');
  assert.ok(r.rows[0].edited_at);
  const del = await w.q(w.U.c1, 'delete from crm_change_requests where id = $1 returning id', [id]);
  assert.equal(del.rows.length, 1);
});

test('petición de cambio: ya con un avance posterior, ni se edita ni se cancela; los ajenos nunca; al editar no se mueve de grupo ni de autor', async () => {
  const w = await world();
  const id = await request(w);
  // otro cliente y el equipo no tocan la petición ajena
  assert.equal((await w.q(w.U.c2, `update crm_change_requests set body = 'x' where id = $1 returning id`, [id])).rows.length, 0);
  assert.equal((await w.q(w.U.dev, `update crm_change_requests set body = 'x' where id = $1 returning id`, [id])).rows.length, 0);
  assert.equal((await w.q(w.U.c2, 'delete from crm_change_requests where id = $1 returning id', [id])).rows.length, 0);
  // intentar moverla: el disparador conserva grupo y autor
  await w.q(w.U.c1, `update crm_change_requests set body = 'ok', author_id = $2 where id = $1`, [id, w.U.c2.id]);
  const row = (await w.db.query('select author_id, group_id from crm_change_requests where id = $1', [id])).rows[0];
  assert.deepEqual([row.author_id, row.group_id], [w.U.c1.id, w.gid]);
  // el equipo publica un avance DESPUÉS: ya está atendida
  await w.db.query(`insert into crm_project_updates (group_id, author_id, body, created_at) values ($1, $2, 'Hecho', now() + interval '1 minute')`, [w.gid, w.U.dev.id]);
  assert.equal((await w.q(w.U.c1, `update crm_change_requests set body = 'tarde' where id = $1 returning id`, [id])).rows.length, 0);
  assert.equal((await w.q(w.U.c1, 'delete from crm_change_requests where id = $1 returning id', [id])).rows.length, 0);
  // un avance ANTERIOR a la petición no la cierra
  const id2 = await request(w, w.U.c1, 'Otra');
  await w.db.query(`update crm_project_updates set created_at = now() - interval '1 day'`);
  assert.equal((await w.q(w.U.c1, 'delete from crm_change_requests where id = $1 returning id', [id2])).rows.length, 1);
});

test('comprobante: el cliente lo quita sólo en revisión y recibe la ruta; confirmado no; ajenos no', async () => {
  const w = await world();
  await w.q(w.U.c1, 'select public.crm_charges_ensure($1)', [w.gid]);
  const [first] = await w.charges();
  const path = `${w.gid}/1-a.png`;
  const proof = (await w.q(w.U.c1, 'select public.crm_proof_add($1, $2, $3) as id', [first.id, path, 'a.png'])).rows[0].id;
  await forbidden(w.q(w.U.c2, 'select public.crm_proof_delete($1)', [proof]));
  await forbidden(w.q(w.U.v1, 'select public.crm_proof_delete($1)', [proof]));
  assert.equal((await w.q(w.U.c1, 'select public.crm_proof_delete($1) as p', [proof])).rows[0].p, path);
  assert.equal((await w.db.query('select count(*)::int n from crm_transfer_proofs')).rows[0].n, 0);
  // confirmado: ya no se quita
  const p2 = (await w.q(w.U.c1, 'select public.crm_proof_add($1, $2, $3) as id', [first.id, `${w.gid}/2-b.png`, 'b.png'])).rows[0].id;
  await w.db.query(`update crm_transfer_proofs set status = 'confirmado' where id = $1`, [p2]);
  await assert.rejects(w.q(w.U.c1, 'select public.crm_proof_delete($1)', [p2]), /NOT_IN_REVIEW/);
});

test('la regla del bucket: un archivo sólo se puede quitar si ya ningún registro lo usa', async () => {
  const w = await world();
  await w.db.query(`insert into crm_client_files (group_id, uploader_id, kind, name, path) values ($1, $2, 'file', 'a.pdf', $3)`, [w.gid, w.U.c1.id, `${w.gid}/a.pdf`]);
  const inUse = async (b, p) => (await w.q(w.U.c1, 'select public.crm_file_path_in_use($1, $2) as u', [b, p])).rows[0].u;
  assert.equal(await inUse('client-files', `${w.gid}/a.pdf`), true);
  assert.equal(await inUse('client-files', `${w.gid}/otra.pdf`), false);
  await w.q(w.U.c1, 'delete from crm_client_files where path = $1', [`${w.gid}/a.pdf`]);       // la política de la fila ya existía
  assert.equal(await inUse('client-files', `${w.gid}/a.pdf`), false);
  // el cliente ajeno no puede borrar el registro de otro
  await w.db.query(`insert into crm_client_files (group_id, uploader_id, kind, name, url) values ($1, $2, 'link', 'x', 'https://x.co')`, [w.gid, w.U.c1.id]);
  assert.equal((await w.q(w.U.c2, 'delete from crm_client_files returning id')).rows.length, 0);
});
