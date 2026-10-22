import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadActivePatterns } from './patternSync.js';
import { evaluateStatusPins, applyStatusPins } from '../src/utils/statusPin.js';
import {
  functionsInSql, evaluatePublicFunctions, anonInsertTablesInSql, fixFunctionSearchPath, removeFunctionsFromSql, guardFunctionsInMigration,
} from '../src/utils/publicFunctionGuard.js';
import { evaluateAdminTables, fixAdminTables } from '../src/utils/rlsPolicyGuard.js';
import { newDb, applyModules, addUser, asUser, asAnon, count, changed, rejected } from './pgHarness.js';

// 2026-10-21 — los casos de los guards contra un Postgres real: no sólo que el texto se vea bien, sino que la seguridad
// que diseñamos FUNCIONA (with check fijado, función pública con on conflict do nothing, lo que el guard deja o quita).
const recipes = new Map((await loadActivePatterns()).map((p) => [p.id, p]));
const sqlOf = (id) => recipes.get(id).codeContext.split('// src/components')[0].replace(/^-- MIGRATION[^\n]*\n/, '');

test('B-2: con el pin aplicado, anon sólo guarda con el estatus de la base y el campo que el visitante elige libre sigue libre', async () => {
  const MIG = `create type public.estado_t as enum ('pendiente', 'confirmada');
create table public.reservas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  estado public.estado_t not null default 'pendiente',
  cantidad integer not null default 1,
  notas text default ''
);
alter table public.reservas enable row level security;
create policy "visitors reservas" on public.reservas for insert to anon with check (length(nombre) between 1 and 120);`;
  const PATH = 'supabase/migrations/20261021000000_reservas.sql';
  // el formulario manda nombre y cantidad (dato del visitante); NO manda estado ni notas
  const form = { 'src/components/R.tsx': "await supabase.from('reservas').insert({ nombre: n, cantidad: c });" };
  const verdict = evaluateStatusPins(new Map([[PATH, MIG], ...Object.entries(form)]), [{ path: PATH, sql: MIG }]);
  const fixed = applyStatusPins(MIG, verdict.pins);
  assert.deepEqual(verdict.pins.map((p) => p.column).sort(), ['estado', 'notas']);

  const hole = await newDb();
  await hole.exec(MIG);
  await asAnon(hole, async () => {
    assert.equal(await changed(hole, "insert into public.reservas (nombre, estado) values ('Eva', 'confirmada')"), 1, 'sin el pin: se auto-confirma');
  });

  const db = await newDb();
  await db.exec(fixed);
  await asAnon(db, async () => {
    assert.equal(await changed(db, "insert into public.reservas (nombre, cantidad) values ('Ana', 3)"), 1, 'lo que manda el formulario entra');
    assert.equal(await changed(db, "insert into public.reservas (nombre, estado) values ('Bob', 'pendiente')"), 1, 'mandar el valor de la base es igual a no mandarlo');
    assert.equal(await rejected(db, "insert into public.reservas (nombre, estado) values ('Eva', 'confirmada')"), true, 'el pin lo impide');
    assert.equal(await rejected(db, "insert into public.reservas (nombre, notas) values ('Eva', 'algo')"), true, 'una constante que el formulario no manda también se fija');
    assert.equal(await rejected(db, "insert into public.reservas (nombre) values ('')"), true, 'lo que ya validaba la política sigue validando');
  });
  assert.deepEqual((await db.query("select nombre, estado::text, cantidad from public.reservas order by nombre")).rows,
    [{ nombre: 'Ana', estado: 'pendiente', cantidad: 3 }, { nombre: 'Bob', estado: 'pendiente', cantidad: 1 }]);
});

test('receta nebu-public-form-safe (una tabla): el visitante envía, no lee y no elige el estatus', async () => {
  const db = await newDb();
  await applyModules(db);
  await db.exec(sqlOf('nebu-public-form-safe'));
  await asAnon(db, async () => {
    assert.equal(await changed(db, "insert into public.solicitudes (nombre, email, mensaje) values ('Ana', 'ana@x.com', 'hola')"), 1);
    assert.equal(await rejected(db, "insert into public.solicitudes (nombre, email, mensaje, estado) values ('Eva', 'eva@x.com', 'hola', 'revisada')"), true);
    assert.equal(await rejected(db, "insert into public.solicitudes (nombre, email, mensaje) values ('Eva', 'no-es-correo', 'hola')"), true);
    assert.equal(await count(db, 'public.solicitudes'), 0, 'no puede leer lo que envió');
  });
  // Bloque A: el lead entra sin cuenta, queda como 'nuevo' aunque el visitante mande otro estatus, y sólo el admin lo ve.
  assert.deepEqual((await db.query('select estado from public.solicitudes')).rows, [{ estado: 'nuevo' }]);
  const admin = await addUser(db, 'a@x.com', ['admin']);
  const cliente = await addUser(db, 'c@x.com', ['cliente']);
  await asUser(db, cliente, async () => assert.equal(await count(db, 'public.solicitudes'), 0, 'una clienta no ve los leads'));
  await asUser(db, admin, async () => assert.equal(await count(db, 'public.solicitudes'), 1, 'el admin sí'));
});

test('receta nebu-public-form-function: crea la clienta una vez (on conflict do nothing), guarda la reserva, devuelve sólo el id y el visitante no toca las tablas', async () => {
  const db = await newDb();
  await applyModules(db);
  await db.exec(sqlOf('nebu-public-form-function'));
  const call = (nombre, email, clase = 'Pilates') => db.query(
    "select public.crear_reserva($1, $2, '', $3, '2026-12-01', '10:00', 'sin notas') as id", [nombre, email, clase]);
  await asAnon(db, async () => {
    const first = (await call('Ana', 'ana@x.com')).rows[0].id;
    const second = (await call('Ana', 'ANA@x.com ')).rows[0].id; // mismo correo con otra escritura: la misma clienta
    assert.match(first, /^[0-9a-f-]{36}$/);
    assert.notEqual(first, second);
    assert.equal(await rejected(db, "select public.crear_reserva('', 'x@x.com', '', 'Pilates', '2026-12-01', '10:00', '')"), true, 'valida adentro');
    assert.equal(await rejected(db, "select public.crear_reserva('Eva', 'no-correo', '', 'Pilates', '2026-12-01', '10:00', '')"), true);
    // el visitante sólo puede llamar a la función
    for (const sql of ['select * from public.clientes', 'select * from public.reservas']) assert.equal(await count(db, sql.replace('select * from', '').trim()), 0);
    assert.equal(await rejected(db, "insert into public.reservas (cliente_id, clase, fecha, hora) values (gen_random_uuid(), 'x', '2026-12-01', '10:00')"), true);
    assert.equal(await rejected(db, "insert into public.clientes (nombre, email) values ('X', 'x@y.com')"), true);
  });
  assert.equal(await count(db, 'public.clientes'), 1, 'una sola clienta');
  assert.equal(await count(db, 'public.reservas'), 2, 'dos reservas');
  assert.deepEqual((await db.query('select estado from public.reservas')).rows.map((r) => r.estado), ['pendiente', 'pendiente'], 'el estatus lo pone la base');
  // y la función de la receta pasa su propio guard
  assert.deepEqual(evaluatePublicFunctions(functionsInSql(sqlOf('nebu-public-form-function')), {
    anonInsertTables: anonInsertTablesInSql(sqlOf('nebu-public-form-function')), grantsSql: sqlOf('nebu-public-form-function'),
  }), []);
});

// --- el ataque es real, y el guard lo quita -------------------------------------------------------------------------

const EVIL = `create or replace function public.hazme_admin(_email text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if length(_email) < 3 then raise exception 'x'; end if;
  insert into public.user_roles (user_id, role) select id, 'admin' from auth.users where email = _email;
end;
$$;
grant execute on function public.hazme_admin(text) to anon;`;
const TABLES = "create table public.notas (id uuid primary key default gen_random_uuid(), texto text);\n";

test('función que escribe user_roles: SIN el guard, un visitante se hace admin; con el guard (reparación que no sirve → respaldo A) no queda nada', async () => {
  const hole = await newDb();
  await applyModules(hole);
  const eve = await addUser(hole, 'eve@x.com', []);
  await hole.exec(EVIL);
  await asAnon(hole, async () => { await hole.query("select public.hazme_admin('eve@x.com')"); });
  assert.deepEqual((await hole.query('select role from public.user_roles where user_id = $1', [eve])).rows, [{ role: 'admin' }], 'el ataque funciona sin el guard');

  const evaluate = (sql) => evaluatePublicFunctions(functionsInSql(sql, 'm.sql'), { grantsSql: sql });
  assert.deepEqual(evaluate(EVIL).map((f) => f.kind), ['fn-forbidden-write']);
  const r = await guardFunctionsInMigration(TABLES + EVIL, { evaluate, repair: async (s) => s });
  assert.equal(r.outcome, 'fallback');

  const db = await newDb();
  await applyModules(db);
  const eve2 = await addUser(db, 'eve@x.com', []);
  await db.exec(r.sql); // la migración que SÍ llega a la base: se aplica sin error
  assert.equal(await count(db, 'public.notas'), 0, 'lo demás de la migración quedó');
  await asAnon(db, async () => {
    assert.equal(await rejected(db, "select public.hazme_admin('eve@x.com')"), true, 'la función ya no existe');
  });
  assert.equal(await count(db, 'public.user_roles where user_id = \'' + eve2 + '\''), 0);
});

test('función sin search_path: el arreglo sin IA produce una función válida que sigue funcionando', async () => {
  const sql = sqlOf('nebu-public-form-function').replace('set search_path = public\n', '');
  const evaluate = (s) => evaluatePublicFunctions(functionsInSql(s, 'm.sql'));
  assert.deepEqual(evaluate(sql).map((f) => f.kind), ['fn-search-path']);
  const fixed = fixFunctionSearchPath(sql, new Set(['crear_reserva']));
  assert.deepEqual(evaluate(fixed), []);
  const db = await newDb();
  await applyModules(db);
  await db.exec(fixed);
  await asAnon(db, async () => {
    assert.match((await db.query("select public.crear_reserva('Ana', 'ana@x.com', '', 'Pilates', '2026-12-01', '10:00', '') as id")).rows[0].id, /^[0-9a-f-]{36}$/);
  });
  // y la migración sin la función (respaldo A) también se aplica
  const without = removeFunctionsFromSql(sql, ['crear_reserva']);
  const db2 = await newDb();
  await applyModules(db2);
  await db2.exec(without);
  assert.equal(await count(db2, 'public.clientes'), 0);
});

test('tabla del panel de admin: la política abierta que la IA escribió sale y entra la de sólo-admin; el SQL corregido se aplica y cierra de verdad', async () => {
  const MIG = `create table public.clientes (id uuid primary key default gen_random_uuid(), nombre text);
alter table public.clientes enable row level security;
create policy "todos ven" on public.clientes for select to authenticated using (true);`;
  const PATH = 'supabase/migrations/20261021000000_clientes.sql';
  const files = new Map([['src/pages/admin/Clientes.tsx', "await supabase.from('clientes').select('*');"]]);
  const { findings } = evaluateAdminTables([{ path: PATH, sql: MIG }], files, { hasRole: true });
  const fixed = fixAdminTables(MIG, findings);

  const hole = await newDb();
  await applyModules(hole);
  await hole.exec(MIG);
  await hole.query("insert into public.clientes (nombre) values ('Ana')");
  const cliente = await addUser(hole, 'c@x.com', ['cliente']);
  await asUser(hole, cliente, async () => assert.equal(await count(hole, 'public.clientes'), 1, 'sin el guard cualquier cliente lee la tabla del panel'));

  const db = await newDb();
  await applyModules(db);
  await db.exec(fixed);
  await db.query("insert into public.clientes (nombre) values ('Ana')");
  const admin = await addUser(db, 'a@x.com', ['admin']);
  const otro = await addUser(db, 'o@x.com', ['cliente']);
  await asUser(db, otro, async () => assert.equal(await count(db, 'public.clientes'), 0, 'con el guard, un cliente no ve nada'));
  await asUser(db, admin, async () => {
    assert.equal(await count(db, 'public.clientes'), 1);
    assert.equal(await changed(db, "update public.clientes set nombre = 'Ana M.'"), 1, 'y el admin sigue pudiendo todo');
  });
});
