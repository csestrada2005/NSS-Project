import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM Transcripts (2026-11-02): la migración 20240128 contra un Postgres real, encadenada después de la 16, 17, 19 y 22.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel', '20240128000000_crm_transcripts'];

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
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select, insert, delete on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role, name) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, name ?? email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin', 'Ana'), v1: await u('v@nebustudio.com', 'vendedor', 'Vera'), dev1: await u('d1@nebustudio.com', 'dev', 'Dani'),
    dev2: await u('d2@nebustudio.com', 'dev', 'Dora'), c1: await u('c1@gmail.com', 'cliente', 'Cli Uno'), c2: await u('c2@gmail.com', 'cliente', 'Cli Dos') };
  await db.exec(`begin;\n${CHAIN.map(mig).join('\n')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, 'Sitio Luna', 25000, $2) returning id`, [U.v1.id, U.c1.id])).rows[0].id;
  await db.query(`update deals set stage = 'closed_won' where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev1.id, U.admin.id]);
  const add = (who, title, o = {}) => q(who, 'insert into crm_transcripts (group_id, title, body, file_path, file_name, shared_with_client, uploaded_by) values ($1, $2, $3, $4, $5, $6, $7) returning id',
    [o.group ?? gid, title, o.body === undefined ? 'texto' : o.body, o.path ?? null, o.name ?? null, o.shared ?? false, who.id]);
  const titles = async (who) => (await q(who, 'select title from crm_transcripts order by title')).rows.map((r) => r.title);
  return { db, U, q, gid, add, titles };
}

test('T1 un miembro sube: el equipo lo ve, el grupo recibe el mensaje y los demás miembros el aviso (no quien lo subió)', async () => {
  const w = await world();
  await w.add(w.U.dev1, 'Kickoff');
  for (const who of [w.U.admin, w.U.v1, w.U.dev1]) assert.deepEqual(await w.titles(who), ['Kickoff'], who.email);
  const msg = (await w.db.query(`select kind, author_id, body from crm_group_messages where body like '%transcript%'`)).rows;
  assert.deepEqual([msg.length, msg[0].kind, msg[0].author_id, msg[0].body], [1, 'system', null, 'Dani subió el transcript «Kickoff».']);
  const n = (await w.db.query(`select user_id from notifications where type = 'transcript_uploaded'`)).rows.map((r) => r.user_id).sort();
  assert.deepEqual(n, [w.U.admin.id, w.U.v1.id].sort());
});

test('T2 el cliente sube el suyo y lo ve; el equipo lo ve; subir como otra persona se rechaza', async () => {
  const w = await world();
  await w.add(w.U.c1, 'Mi llamada');
  assert.deepEqual(await w.titles(w.U.c1), ['Mi llamada']);
  assert.deepEqual(await w.titles(w.U.dev1), ['Mi llamada']);
  await assert.rejects(w.q(w.U.c1, 'insert into crm_transcripts (group_id, title, body, uploaded_by) values ($1, $2, $3, $4)', [w.gid, 'Falso', 'x', w.U.dev1.id]));
});

test('T3 lo del equipo NO se ve para el cliente hasta que se comparte; al compartir (al subir o después) se le avisa', async () => {
  const w = await world();
  await w.add(w.U.dev1, 'Interna');
  const id = (await w.add(w.U.dev1, 'Pendiente de compartir')).rows[0].id;
  await w.add(w.U.v1, 'Compartida', { shared: true });
  assert.deepEqual(await w.titles(w.U.c1), ['Compartida']);
  assert.equal((await w.db.query(`select count(*)::int n from notifications where type = 'transcript_shared'`)).rows[0].n, 1);
  await w.q(w.U.dev1, 'update crm_transcripts set shared_with_client = true where id = $1', [id]);
  assert.deepEqual(await w.titles(w.U.c1), ['Compartida', 'Pendiente de compartir']);
  const n = (await w.db.query(`select user_id, body from notifications where type = 'transcript_shared' order by created_at`)).rows;
  assert.deepEqual([n.length, n[1].user_id, n[1].body], [2, w.U.c1.id, 'Sitio Luna: Pendiente de compartir']);
  await w.q(w.U.dev1, 'update crm_transcripts set shared_with_client = true where id = $1', [id]);   // ya compartido: no se avisa otra vez
  assert.equal((await w.db.query(`select count(*)::int n from notifications where type = 'transcript_shared'`)).rows[0].n, 2);
});

test('T4 quien no es del proyecto (dev ajeno, otro cliente) no ve, no sube y no borra', async () => {
  const w = await world();
  const id = (await w.add(w.U.dev1, 'Compartida', { shared: true })).rows[0].id;
  for (const who of [w.U.dev2, w.U.c2]) {
    assert.deepEqual(await w.titles(who), [], who.email);
    await assert.rejects(w.add(who, 'Intruso'), who.email);
    assert.equal((await w.q(who, 'delete from crm_transcripts where id = $1 returning 1', [id])).rows.length, 0);
  }
});

test('T5 edita y borra quien lo subió (o el admin); el vendedor no toca lo de otro; grupo, autor y archivo no cambian', async () => {
  const w = await world();
  const id = (await w.add(w.U.dev1, 'Original', { body: 'a', path: `${w.gid}/a.pdf`, name: 'a.pdf' })).rows[0].id;
  assert.equal((await w.q(w.U.dev1, `update crm_transcripts set title = 'Editado', body = 'b' where id = $1 returning 1`, [id])).rows.length, 1);
  assert.equal((await w.q(w.U.v1, `update crm_transcripts set title = 'Robado' where id = $1 returning 1`, [id])).rows.length, 0);
  assert.equal((await w.q(w.U.v1, 'delete from crm_transcripts where id = $1 returning 1', [id])).rows.length, 0);
  await assert.rejects(w.q(w.U.dev1, `update crm_transcripts set file_path = 'otro' where id = $1`, [id]));
  await assert.rejects(w.q(w.U.admin, `update crm_transcripts set uploaded_by = $2 where id = $1`, [id, w.U.admin.id]));
  assert.equal((await w.q(w.U.admin, `update crm_transcripts set title = 'Admin' where id = $1 returning 1`, [id])).rows.length, 1);
  assert.equal((await w.q(w.U.admin, 'delete from crm_transcripts where id = $1 returning 1', [id])).rows.length, 1);
});

test('T6 validaciones: necesita texto o archivo, título 1-200, texto no vacío; sólo grupos de proyecto', async () => {
  const w = await world();
  await assert.rejects(w.add(w.U.dev1, 'Vacío', { body: null }));
  await assert.rejects(w.add(w.U.dev1, '', {}));
  await assert.rejects(w.add(w.U.dev1, 'x'.repeat(201)));
  await assert.rejects(w.add(w.U.dev1, 'Sin texto', { body: '' }));
  await w.add(w.U.dev1, 'Sólo archivo', { body: null, path: `${w.gid}/x.vtt`, name: 'x.vtt' });
  const general = (await w.db.query(`select id from crm_groups where kind = 'team'`)).rows[0].id;
  await assert.rejects(w.add(w.U.admin, 'En General', { group: general }));
});

test('T7 almacenamiento: crea el bucket privado (10 MB, sin imágenes); sube sólo en la carpeta de su proyecto; el cliente lee el archivo sólo si el registro es visible para él', async () => {
  const w = await world();
  const b = (await w.db.query(`select public, file_size_limit::int lim, allowed_mime_types m from storage.buckets where id = 'transcripts'`)).rows;
  assert.deepEqual([b.length, b[0].public, b[0].lim, b[0].m.includes('image/png')], [1, false, 10485760, false]);
  const put = (who, name) => w.q(who, `insert into storage.objects (bucket_id, name) values ('transcripts', $1)`, [name]);
  await put(w.U.c1, `${w.gid}/cliente.pdf`);
  await put(w.U.dev1, `${w.gid}/equipo.pdf`);
  await put(w.U.admin, `${w.gid}/admin.pdf`);
  for (const who of [w.U.c2, w.U.dev2]) await assert.rejects(put(who, `${w.gid}/intruso.pdf`), who.email);
  await assert.rejects(put(w.U.c1, `${w.U.c1.id.replace(/./, '0')}/otro.pdf`));
  await w.add(w.U.dev1, 'Con archivo del equipo', { path: `${w.gid}/equipo.pdf`, name: 'equipo.pdf' });
  const visible = async (who, name) => (await w.q(who, `select 1 from storage.objects where name = $1`, [name])).rows.length;
  assert.equal(await visible(w.U.dev1, `${w.gid}/equipo.pdf`), 1);
  assert.equal(await visible(w.U.c1, `${w.gid}/equipo.pdf`), 0);                     // no compartido: el cliente no lo lee
  await w.db.query(`update crm_transcripts set shared_with_client = true`);
  assert.equal(await visible(w.U.c1, `${w.gid}/equipo.pdf`), 1);                     // compartido: ya
  assert.equal(await visible(w.U.c2, `${w.gid}/equipo.pdf`), 0);                     // otro cliente: nunca
});

test('T8 el endurecimiento: un nombre de carpeta que NO es uuid en OTRO bucket se rechaza por permisos (no truena por conversión), y las reglas de client-files siguen funcionando', async () => {
  const w = await world();
  await assert.rejects(w.q(w.U.dev1, `insert into storage.objects (bucket_id, name) values ('otro-bucket', 'proyecto/logo.png')`), /row-level security/);
  await assert.rejects(w.q(w.U.c1, `insert into storage.objects (bucket_id, name) values ('transcripts', 'no-es-uuid/x.pdf')`));
  const p = (await w.db.query(`select policyname from pg_policies where schemaname = 'storage' order by 1`)).rows.map((r) => r.policyname);
  assert.deepEqual(p, ['client-files: insert', 'client-files: read', 'transcripts: delete', 'transcripts: insert', 'transcripts: read']);
  await w.q(w.U.c1, `insert into storage.objects (bucket_id, name) values ('client-files', $1)`, [`${w.gid}/brief.pdf`]);
  await assert.rejects(w.q(w.U.c2, `insert into storage.objects (bucket_id, name) values ('client-files', $1)`, [`${w.gid}/brief2.pdf`]));
});
