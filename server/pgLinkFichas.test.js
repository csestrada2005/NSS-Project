import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadActivePatterns } from './patternSync.js';
import { linkableFrom, previewLink, applyLink, orphansQuery } from './linkFichas.js';
import { fichaTablesFrom } from './projectRoles.js';
import { newDb, applyModules, addUser, asUser, asAnon, count } from './pgHarness.js';
import { policiesFor } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';

// 2026-10-22 — «Vincular» contra Postgres REAL, con la función y las tablas de la receta.
const recipes = new Map((await loadActivePatterns()).map((p) => [p.id, p]));
const RECIPE_SQL = recipes.get('nebu-public-form-function').codeContext.split('// src/components')[0].replace(/^-- MIGRATION[^\n]*\n/, '');
const EXTRA = `
create table public.pagos (id uuid primary key default gen_random_uuid(), cliente_id uuid not null references public.clientes(id) on delete cascade, monto numeric);
alter table public.pagos enable row level security;
create table public.expedientes (id uuid primary key default gen_random_uuid(), cliente_id uuid not null unique references public.clientes(id) on delete cascade, nota text);
alter table public.expedientes enable row level security;
`;

async function world() {
  const db = await newDb();
  await applyModules(db);
  await db.exec(RECIPE_SQL + EXTRA);
  const schemas = tableSchemas([['supabase/migrations/20261022000000_recipe.sql', RECIPE_SQL + EXTRA]]);
  const spec = { rol: 'cliente', nombre: 'Cliente', tablas: { reservas: ['leer_propias'], pagos: ['leer_propias'] } };
  await db.exec(policiesFor(spec, schemas).map((p) => p.sql).join('\n'));
  const run = async (sql) => {
    try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, error: e.message }; }
  };
  // la ficha tal como la lee la pestaña Roles
  const linked = await db.query(`
    select 'clientes' as table_name, 'user_id' as link_column, true as one_per_user, 'id' as pk_column, c.column_name, c.data_type, c.is_nullable, c.column_default, c.is_identity, c.is_generated
    from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'clientes'`);
  const fichas = fichaTablesFrom(linked.rows);
  const stateFor = async () => ({
    status: 'ready', roles: ['admin', 'cliente'], fichas,
    users: (await db.query('select id, email from auth.users')).rows.map((u) => ({ ...u, roles: [] })),
  });
  const reservar = (nombre, email) => db.query("select public.crear_reserva($1, $2, '', 'Pilates', '2026-12-01', '10:00', '')", [nombre, email]);
  const orphanId = async (email) => (await db.query("select id::text from public.clientes where email = $1 and user_id is null", [email])).rows[0]?.id;
  return { db, run, fichas, stateFor, reservar, orphanId };
}
const input = (table, userId, orphanId) => ({ table, userId, orphanId });

test('ofrece vincular sólo cuenta + ficha sin cuenta del MISMO correo (mayúsculas y espacios no importan)', async () => {
  const w = await world();
  await asAnon(w.db, async () => { await w.reservar('Ana', 'ana@x.com'); await w.reservar('Bob', 'bob@x.com'); });
  const ana = await addUser(w.db, ' ANA@x.com', ['cliente']);
  const orphans = (await w.run(orphansQuery(w.fichas[0]))).rows;
  const list = linkableFrom((await w.stateFor()).users, new Map([['clientes', orphans]]));
  assert.deepEqual(list.map((l) => [l.userId, l.email]), [[ana, 'ana@x.com']]);
});

test('sin ficha de la cuenta: la ficha sin cuenta recibe la cuenta y la clienta ve todo', async () => {
  const w = await world();
  await asAnon(w.db, async () => { await w.reservar('Ana', 'ana@x.com'); await w.reservar('Ana', 'ana@x.com'); });
  const ana = await addUser(w.db, 'ana@x.com', ['cliente']);
  const state = await w.stateFor();
  const orphan = await w.orphanId('ana@x.com');
  assert.equal((await previewLink(w.run, state, input('clientes', ana, orphan))).plan.mode, 'link');
  const r = await applyLink(w.run, state, input('clientes', ana, orphan));
  assert.equal(r.ok, true);
  await asUser(w.db, ana, async () => assert.equal(await count(w.db, 'public.reservas'), 2));
  assert.equal(await count(w.db, 'public.clientes'), 1);
});

test('la ficha de la cuenta está vacía: se borra y la anterior recibe la cuenta (queda registro)', async () => {
  const w = await world();
  await asAnon(w.db, async () => { await w.reservar('Ana', 'ana@x.com'); });
  const ana = await addUser(w.db, 'ana@x.com', ['cliente']);
  await w.db.query("insert into public.clientes (user_id, nombre, email) values ($1, 'Ana', 'ana@x.com')", [ana]);
  const orphan = await w.orphanId('ana@x.com');
  const r = await applyLink(w.run, await w.stateFor(), input('clientes', ana, orphan));
  assert.equal(r.ok, true);
  assert.equal(r.log.mode, 'replace');
  assert.equal(r.log.deleted.length, 1);
  assert.equal(await count(w.db, 'public.clientes'), 1);
  await asUser(w.db, ana, async () => assert.equal(await count(w.db, 'public.reservas'), 1));
});

test('las dos fichas tienen datos (reservas y pagos): todo queda en UNA ficha y el registro dice qué se movió', async () => {
  const w = await world();
  await asAnon(w.db, async () => { await w.reservar('Ana', 'ana@x.com'); await w.reservar('Ana', 'ana@x.com'); });
  const ana = await addUser(w.db, 'ana@x.com', ['cliente']);
  await asUser(w.db, ana, async () => { await w.reservar('Ana', 'ana@x.com'); });
  const orphan = await w.orphanId('ana@x.com');
  await w.db.query("insert into public.pagos (cliente_id, monto) values ($1, 100), ($1, 50)", [orphan]);
  const state = await w.stateFor();
  const pre = await previewLink(w.run, state, input('clientes', ana, orphan));
  assert.equal(pre.plan.mode, 'merge');
  assert.deepEqual(pre.plan.orphanRows.map((x) => [x.table, x.count]).sort(), [['pagos', 2], ['reservas', 2]]);
  assert.equal(await count(w.db, 'public.clientes'), 2, 'la vista previa no cambia nada');
  const r = await applyLink(w.run, state, input('clientes', ana, orphan));
  assert.equal(r.ok, true);
  assert.deepEqual(r.log.moved.map((x) => [x.table, x.count]).sort(), [['pagos', 2], ['reservas', 2]]);
  assert.equal(await count(w.db, 'public.clientes'), 1, 'la sobrante se borró');
  await asUser(w.db, ana, async () => {
    assert.equal(await count(w.db, 'public.reservas'), 3);
    assert.equal(await count(w.db, 'public.pagos'), 2);
  });
});

test('una llave única choca (un expediente por ficha en las dos): se cancela TODO y no se pierde nada', async () => {
  const w = await world();
  await asAnon(w.db, async () => { await w.reservar('Ana', 'ana@x.com'); });
  const ana = await addUser(w.db, 'ana@x.com', ['cliente']);
  await asUser(w.db, ana, async () => { await w.reservar('Ana', 'ana@x.com'); });
  const orphan = await w.orphanId('ana@x.com');
  const account = (await w.db.query('select id from public.clientes where user_id = $1', [ana])).rows[0].id;
  await w.db.query("insert into public.expedientes (cliente_id, nota) values ($1, 'a'), ($2, 'b')", [orphan, account]);
  const before = [await count(w.db, 'public.clientes'), await count(w.db, 'public.reservas'), await count(w.db, 'public.expedientes')];
  const r = await applyLink(w.run, await w.stateFor(), input('clientes', ana, orphan));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'link_conflict');
  assert.deepEqual([await count(w.db, 'public.clientes'), await count(w.db, 'public.reservas'), await count(w.db, 'public.expedientes')], before, 'nada cambió');
});

test('no vincula si el correo no es el mismo, si ya tiene cuenta o si los datos no son seguros', async () => {
  const w = await world();
  await asAnon(w.db, async () => { await w.reservar('Bob', 'bob@x.com'); });
  const ana = await addUser(w.db, 'ana@x.com', ['cliente']);
  const bob = await w.orphanId('bob@x.com');
  const state = await w.stateFor();
  assert.equal((await previewLink(w.run, state, input('clientes', ana, bob))).error, 'not_same_email');
  assert.equal((await previewLink(w.run, state, input('clientes', ana, "x'; drop table public.clientes; --"))).error, 'bad_ids');
  assert.equal((await previewLink(w.run, state, input('otra', ana, bob))).error, 'bad_ficha');
  assert.equal((await previewLink(w.run, state, input('clientes', 'no-existe', bob))).error, 'no_user');
  const anaId = await w.orphanId('ana@x.com');
  assert.equal(anaId, undefined);
  assert.equal(await count(w.db, 'public.clientes'), 1);
});
