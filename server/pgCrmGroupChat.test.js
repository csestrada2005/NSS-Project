import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM C6 (2026-11-21): la migración 20240158 (chat de grupos: adjuntos, búsqueda, menciones) contra un Postgres real, encadenada tras las anteriores.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');

const BEFORE = `
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema storage to authenticated;
grant select, insert on storage.objects to authenticated;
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
  '20240139000000_crm_transfers', '20240140000000_crm_invoice', '20240142000000_crm_client_corrections', '20240143000000_crm_team_corrections', '20240158000000_crm_group_chat'];

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    dev: await u('d@nebustudio.com', 'dev'), c1: await u('c1@gmail.com', 'cliente') };
  await db.exec(['begin;', ...CHAIN.map(mig), 'commit;'].join(String.fromCharCode(10)));
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, 'Sitio Luna', 0, $2) returning id`, [U.v1.id, U.c1.id])).rows[0].id;
  await db.query(`update deals set stage = 'closed_won', closed_at = now() where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev.id, U.admin.id]);
  return { db, U, q, gid };
}
const send = (w, who, body, extra = []) => w.q(who, 'select public.crm_group_send($1, $2, $3, $4, $5, $6) id', [w.gid, body, extra[0] ?? [], extra[1] ?? null, extra[2] ?? null, extra[3] ?? null]);
const notes = async (w, who) => (await w.db.query(`select title, payload from notifications where user_id = $1 and type = 'group_mention'`, [who.id])).rows;

test('menciones: avisa sólo a MIEMBROS mencionados (nunca a quien escribe ni a quien no está en el grupo) y la notificación lleva el mensaje', async () => {
  const w = await world();
  const id = (await send(w, w.U.v1, 'Hola @dev, ¿ya?', [[w.U.dev.id, w.U.v1.id, w.U.v2.id, w.U.c1.id]])).rows[0].id;
  const got = await notes(w, w.U.dev);
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].payload.group_id, got[0].payload.message_id], [w.gid, id]);
  assert.match(got[0].title, /Sitio Luna/);
  for (const who of [w.U.v1, w.U.v2, w.U.c1]) assert.equal((await notes(w, who)).length, 0);
  await send(w, w.U.v1, 'sin menciones');
  assert.equal((await w.db.query(`select count(*)::int n from notifications where type = 'group_mention'`)).rows[0].n, 1);
});

test('envío: quien no es del grupo no puede; mensaje vacío o ruta de otro grupo se rechazan', async () => {
  const w = await world();
  await assert.rejects(send(w, w.U.v2, 'cuelo'), /FORBIDDEN/);
  await assert.rejects(send(w, w.U.c1, 'cuelo'), /FORBIDDEN/);
  await assert.rejects(send(w, w.U.v1, ''), /check/);
  await assert.rejects(send(w, w.U.v1, 'foto', [[], `${w.U.v1.id}/x.png`, 'x.png', 'image/png']), /crm_group_messages_file_ck/);
  await assert.rejects(send(w, w.U.v1, 'foto', [[], `${w.gid}/x.png`, null, 'image/png']), /crm_group_messages_file_ck/);
  const ok = await send(w, w.U.v1, 'foto', [[], `${w.gid}/1-x.png`, 'x.png', 'image/png']);
  assert.equal((await w.db.query('select file_name from crm_group_messages where id = $1', [ok.rows[0].id])).rows[0].file_name, 'x.png');
});

test('búsqueda: encuentra por palabra (sin importar mayúsculas), no devuelve borrados, % y _ no son comodines, y sólo la ve quien está en el grupo', async () => {
  const w = await world();
  await w.db.query(`insert into crm_group_messages (group_id, author_id, body, created_at) values ($1, $2, 'El LOGO nuevo', now() - interval '30 days'), ($1, $2, 'Pago al 100%', now()), ($1, $2, 'otra cosa', now())`, [w.gid, w.U.v1.id]);
  const s = (who, text) => w.q(who, 'select body from crm_group_search($1, $2)', [w.gid, text]).then((r) => r.rows.map((x) => x.body));
  assert.deepEqual(await s(w.U.dev, 'logo'), ['El LOGO nuevo']);
  assert.deepEqual(await s(w.U.dev, '100%'), ['Pago al 100%']);
  assert.deepEqual(await s(w.U.dev, '%%'), []);
  assert.deepEqual(await s(w.U.dev, 'o'), []);          // menos de 2 letras: no busca
  assert.deepEqual(await s(w.U.v2, 'logo'), []);        // no es del grupo: la regla de lectura no le deja ver nada
  assert.deepEqual(await s(w.U.admin, 'logo'), ['El LOGO nuevo']);
  const mine = (await w.q(w.U.v1, `insert into crm_group_messages (group_id, author_id, body) values ($1, $2, 'secreto viejo') returning id`, [w.gid, w.U.v1.id])).rows[0].id;
  await w.q(w.U.v1, 'select public.crm_message_delete($1)', [mine]);
  assert.deepEqual(await s(w.U.dev, 'secreto'), []);
});

test('almacén group-chat-files: privado, 10 MB; miembros y admin suben y leen; no miembro ni cliente ni otro grupo, no', async () => {
  const w = await world();
  const b = (await w.db.query(`select public, file_size_limit::int lim from storage.buckets where id = 'group-chat-files'`)).rows;
  assert.deepEqual([b.length, b[0].public, b[0].lim], [1, false, 10485760]);
  const put = (who, path) => w.q(who, `insert into storage.objects (bucket_id, name) values ('group-chat-files', $1)`, [path]);
  await put(w.U.v1, `${w.gid}/a.png`);
  await put(w.U.admin, `${w.gid}/b.png`);
  for (const who of [w.U.v2, w.U.c1]) await assert.rejects(put(who, `${w.gid}/c.png`), /row-level security/);
  const sees = async (who) => (await w.q(who, `select count(*)::int n from storage.objects where bucket_id = 'group-chat-files'`)).rows[0].n;
  assert.deepEqual([await sees(w.U.dev), await sees(w.U.admin), await sees(w.U.v2), await sees(w.U.c1)], [2, 2, 0, 0]);
  await w.db.query(`insert into storage.objects (bucket_id, name) values ('client-files', 'no-es-uuid/x.pdf')`);   // una ruta de otro bucket no rompe la regla nueva
  assert.equal(await sees(w.U.dev), 2);
});
