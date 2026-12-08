import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser, rejected, count, changed } from './pgHarness.js';

// SH1 (2026-12-08): la migración 20240173 contra un Postgres real. Estado REAL de antes: las políticas tal como las
// leyó Samuel de pg_policies en la DB principal (2026-12-08), incluidas las 4 permisivas de forge_project_collaborators.
const mig = readFileSync(new URL('../supabase/migrations/20240173000000_forge_shared_projects.sql', import.meta.url), 'utf8');
const OWNER = (t) => `(auth.uid() = (select forge_projects.user_id from forge_projects where forge_projects.id = ${t}.project_id))`;

async function world({ migrate = true } = {}) {
  const db = await newDb();
  await db.exec(`
    create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), name text not null, is_public boolean default false);
    create table forge_files (id uuid primary key default gen_random_uuid(), project_id uuid references forge_projects(id), path text, content text);
    create table forge_chat_messages (id uuid primary key default gen_random_uuid(), project_id uuid references forge_projects(id), content text);
    create table forge_snapshots (id uuid primary key default gen_random_uuid(), project_id uuid references forge_projects(id), user_id uuid not null, file_tree jsonb not null default '{}');
    create table forge_project_collaborators (id uuid primary key default gen_random_uuid(), project_id uuid references forge_projects(id), user_id uuid, invited_by uuid, role text, status text);
    create function is_project_public(pid uuid) returns boolean language sql stable security definer as $$ select coalesce((select is_public from forge_projects where id = pid), false) $$;
    alter table forge_projects enable row level security;
    alter table forge_files enable row level security;
    alter table forge_chat_messages enable row level security;
    alter table forge_snapshots enable row level security;
    alter table forge_project_collaborators enable row level security;
    create policy "owner" on forge_projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
    create policy "public_forge_project_read" on forge_projects for select using ((auth.uid() = user_id) or is_project_public(id));
    create policy "owner" on forge_files for all using ${OWNER('forge_files')};
    create policy "public_files_read" on forge_files for select using (project_id in (select id from forge_projects where is_public = true));
    create policy "owner_forge_chat" on forge_chat_messages for all using ${OWNER('forge_chat_messages')} with check ${OWNER('forge_chat_messages')};
    create policy "owner" on forge_snapshots for all using (auth.uid() = user_id);
    create policy "owner_or_collaborator" on forge_project_collaborators for all using ((auth.uid() = invited_by) or (auth.uid() = user_id) or ${OWNER('forge_project_collaborators')});
    create policy "invitee_manage" on forge_project_collaborators for all using (auth.uid() = user_id);
    create policy "collaborator_access" on forge_project_collaborators for all using ((auth.uid() = user_id) or (auth.uid() = invited_by) or ${OWNER('forge_project_collaborators')});
    create policy "owner_manage" on forge_project_collaborators for all using ((auth.uid() = invited_by) or ${OWNER('forge_project_collaborators')});
  `);
  if (migrate) await db.exec(mig);
  const user = async (e) => (await db.query('insert into auth.users (email) values ($1) returning id', [e])).rows[0].id;
  const [owner, dev, stranger, pending] = [await user('o@x'), await user('d@x'), await user('s@x'), await user('p@x')];
  const p = (await db.query("insert into forge_projects (user_id, name) values ($1, 'sitio') returning id", [owner])).rows[0].id;
  await db.query("insert into forge_files (project_id, path, content) values ($1, 'index.html', 'hola')", [p]);
  await db.query("insert into forge_chat_messages (project_id, content) values ($1, 'pedido')", [p]);
  await db.query("insert into forge_snapshots (project_id, user_id) values ($1, $2)", [p, owner]);
  // Como lo deja el servidor (service role): dev aceptado; «pending» con una invitación vieja sin aceptar.
  await db.query("insert into forge_project_collaborators (project_id, user_id, invited_by, role, status) values ($1, $2, $3, 'edit', 'accepted'), ($1, $4, $3, 'edit', 'pending')", [p, dev, owner, pending]);
  return { db, owner, dev, stranger, pending, p };
}

test('el invitado ve el mismo proyecto y edita sus archivos, chat y versiones', async () => {
  const { db, dev, p } = await world();
  await asUser(db, dev, async () => {
    assert.equal(await count(db, 'forge_projects'), 1);
    assert.equal(await count(db, 'forge_files'), 1);
    assert.equal(await count(db, 'forge_chat_messages'), 1);
    assert.equal(await count(db, 'forge_snapshots'), 1);   // la del dueño
    assert.equal(await changed(db, "update forge_files set content = 'cambio del dev' where project_id = $1", [p]), 1);
    assert.equal(await rejected(db, "insert into forge_files (project_id, path, content) values ($1, 'b.html', 'x')", [p]), false);
    assert.equal(await rejected(db, "insert into forge_chat_messages (project_id, content) values ($1, 'otro')", [p]), false);
    assert.equal(await rejected(db, "insert into forge_snapshots (project_id, user_id) values ($1, $2)", [p, dev]), false);
    assert.equal(await count(db, 'forge_project_collaborators'), 1);   // su propia fila: el editor la lee para saber que puede editar
  });
});

test('el dueño ve los cambios y las versiones del invitado', async () => {
  const { db, owner, dev, p } = await world();
  await asUser(db, dev, () => db.query("update forge_files set content = 'cambio del dev' where project_id = $1", [p]));
  await asUser(db, dev, () => db.query('insert into forge_snapshots (project_id, user_id) values ($1, $2)', [p, dev]));
  await asUser(db, owner, async () => {
    assert.equal((await db.query('select content from forge_files')).rows[0].content, 'cambio del dev');
    assert.equal(await count(db, 'forge_snapshots'), 2);
  });
});

test('el invitado no cambia el proyecto en sí (ni su dueño)', async () => {
  const { db, dev, p } = await world();
  await asUser(db, dev, async () => {
    assert.equal(await changed(db, 'update forge_projects set user_id = $1 where id = $2', [dev, p]), 0);
    assert.equal(await changed(db, 'delete from forge_projects where id = $1', [p]), 0);
  });
});

test('un ajeno y una invitación sin aceptar no ven ni tocan nada', async () => {
  const { db, stranger, pending, p } = await world();
  for (const who of [stranger, pending]) {
    await asUser(db, who, async () => {
      for (const t of ['forge_projects', 'forge_files', 'forge_chat_messages', 'forge_snapshots']) assert.equal(await count(db, t), 0, t);
      assert.equal(await rejected(db, "insert into forge_files (project_id, path, content) values ($1, 'x.html', 'x')", [p]), true);
    });
  }
});

test('nadie se agrega, se cambia ni se quita de invitados desde el navegador (solo el servidor)', async () => {
  const { db, owner, dev, stranger, p } = await world();
  await asUser(db, stranger, async () => {
    assert.equal(await rejected(db, "insert into forge_project_collaborators (project_id, user_id, role, status) values ($1, $2, 'edit', 'accepted')", [p, stranger]), true);
  });
  await asUser(db, dev, async () => {
    assert.equal(await changed(db, "update forge_project_collaborators set role = 'read'"), 0);
    assert.equal(await changed(db, 'delete from forge_project_collaborators'), 0);
  });
  await asUser(db, owner, async () => {
    assert.equal(await rejected(db, "insert into forge_project_collaborators (project_id, user_id, role, status) values ($1, $2, 'edit', 'accepted')", [p, stranger]), true);
  });
});

test('mutación: sin la migración, un ajeno SÍ podía agregarse como invitado (el agujero que se cierra)', async () => {
  const { db, stranger, p } = await world({ migrate: false });
  await asUser(db, stranger, async () => {
    assert.equal(await rejected(db, "insert into forge_project_collaborators (project_id, user_id, role, status) values ($1, $2, 'edit', 'accepted')", [p, stranger]), false);
  });
});
