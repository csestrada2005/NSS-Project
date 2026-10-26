import { test } from 'node:test';
import assert from 'node:assert/strict';
import { policiesFor, actionsFor, roleRowSql, validateRoleSpec } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { newDb, applyModules, addUser, asUser, count, changed, rejected } from './pgHarness.js';

// 2026-10-21 — roles genéricos: lectura por política, con una prueba real de quién ve qué filas.
// 2026-10-26 — fase 2: la ESCRITURA es por acciones (funciones security definer), con Postgres real: quién puede qué,
// qué columnas se pueden tocar, qué filas (todas o sólo las suyas), y que ningún rol escribe directo en las tablas.
// Esquema: `notas` (dueño directo: user_id → auth.users), `reservas` (cadena cliente_id → clientes.user_id → auth.users)
// y `pagos` (sin dueño). Dos clientas con sus filas, un usuario con el rol bajo prueba y uno sin rol.
const APP = `
create table public.clientes (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), nombre text);
create table public.reservas (id uuid primary key default gen_random_uuid(), cliente_id uuid references public.clientes(id), fecha text, estado text default 'pendiente');
create table public.notas (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), texto text not null default '', privada text);
create table public.pagos (id uuid primary key default gen_random_uuid(), monto numeric);
alter table public.clientes enable row level security;
alter table public.reservas enable row level security;
alter table public.notas enable row level security;
alter table public.pagos enable row level security;
`;
const schemas = tableSchemas([['supabase/migrations/20261021000000_app.sql', APP]]);

async function world(tablas, acciones, rol = 'recepcion') {
  const db = await newDb();
  await applyModules(db);
  await db.exec(APP);
  const spec = { rol, nombre: rol, areas: ['/recepcion'], tablas, acciones };
  assert.deepEqual(validateRoleSpec(spec, { schemas }).errors, []);
  await db.exec(roleRowSql(spec));
  const sql = [...policiesFor(spec, schemas), ...actionsFor(spec, schemas)].map((p) => p.sql).join('\n');
  await db.exec(sql);
  await db.exec(sql); // re-aplicar: alter policy / create or replace
  const staff = await addUser(db, 'staff@x.com', [rol]);
  const ana = await addUser(db, 'ana@x.com', [rol]); // también tiene el rol: lo suyo es lo propio
  const bob = await addUser(db, 'bob@x.com', [rol]);
  const sin = await addUser(db, 'sin@x.com', []);
  const cAna = (await db.query("insert into public.clientes (user_id, nombre) values ($1, 'Ana') returning id", [ana])).rows[0].id;
  const cBob = (await db.query("insert into public.clientes (user_id, nombre) values ($1, 'Bob') returning id", [bob])).rows[0].id;
  await db.query("insert into public.reservas (cliente_id, fecha) values ($1, 'a1'), ($1, 'a2'), ($2, 'b1')", [cAna, cBob]);
  await db.query("insert into public.notas (user_id, texto, privada) values ($1, 'n-ana', 'p'), ($2, 'n-bob', 'p')", [ana, bob]);
  await db.query('insert into public.pagos (monto) values (100)');
  const id = async (table, col, val) => (await db.query(`select id from public.${table} where ${col} = $1`, [val])).rows[0].id;
  return { db, staff, ana, bob, sin, cAna, cBob, id, rol };
}
const call = (w, fn, ...args) => w.db.query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')})`, args);

test('leer_todas: quien tiene el rol ve TODAS las filas; quien no, ninguna', async () => {
  const w = await world({ reservas: ['leer_todas'], notas: ['leer_todas'], pagos: [] });
  await asUser(w.db, w.staff, async () => {
    assert.equal(await count(w.db, 'public.reservas'), 3);
    assert.equal(await count(w.db, 'public.notas'), 2);
    assert.equal(await count(w.db, 'public.pagos'), 0, 'lista vacía = sin acceso');
  });
  await asUser(w.db, w.sin, async () => {
    assert.equal(await count(w.db, 'public.reservas'), 0);
    assert.equal(await count(w.db, 'public.notas'), 0);
  });
});

test('leer_propias: cada quien ve SÓLO lo suyo (dueño directo y cadena cliente_id → clientes.user_id)', async () => {
  const w = await world({ reservas: ['leer_propias'], notas: ['leer_propias'] });
  await asUser(w.db, w.ana, async () => {
    assert.equal(await count(w.db, 'public.reservas'), 2, 'Ana ve sus dos reservas');
    assert.equal(await count(w.db, 'public.notas'), 1);
    assert.equal((await w.db.query('select texto from public.notas')).rows[0].texto, 'n-ana');
  });
  await asUser(w.db, w.bob, async () => {
    assert.equal(await count(w.db, 'public.reservas'), 1);
    assert.equal(await count(w.db, 'public.notas'), 1);
  });
  await asUser(w.db, w.sin, async () => assert.equal(await count(w.db, 'public.reservas'), 0));
  await asUser(w.db, w.ana, async () => {
    const nombres = (await w.db.query('select nombre from public.clientes')).rows.map((r) => r.nombre);
    assert.deepEqual(nombres, ['Ana'], 'el puente: lee SU ficha y no la de Bob');
  });
});

test('ningún rol escribe DIRECTO, aunque tenga todas las acciones: insert/update/delete rechazados', async () => {
  const w = await world({ '*': ['leer_todas'] }, { '*': [{ tipo: 'crear', columnas: '*' }, { tipo: 'editar_campos', columnas: '*' }, { tipo: 'borrar' }] });
  await asUser(w.db, w.staff, async () => {
    assert.equal(await count(w.db, 'public.reservas'), 3, 'lee');
    assert.equal(await rejected(w.db, "insert into public.reservas (cliente_id, fecha) values ($1, 'x')", [w.cAna]), true);
    assert.equal(await changed(w.db, "update public.reservas set fecha = 'x'"), 0);
    assert.equal(await changed(w.db, 'delete from public.reservas'), 0);
  });
});

test('editar_campos: cambia SÓLO las columnas declaradas; quien no tiene el rol no puede', async () => {
  const w = await world({ reservas: ['leer_todas'] }, { reservas: [{ tipo: 'editar_campos', columnas: ['fecha'] }] });
  const r = await w.id('reservas', 'fecha', 'a1');
  await asUser(w.db, w.staff, async () => {
    await call(w, 'wyrd_recepcion_reservas_editar_campos', r, JSON.stringify({ fecha: 'nueva', estado: 'hackeado', cliente_id: w.cBob }));
  });
  const row = (await w.db.query('select fecha, estado, cliente_id from public.reservas where id = $1', [r])).rows[0];
  assert.deepEqual([row.fecha, row.estado, row.cliente_id], ['nueva', 'pendiente', w.cAna], 'estado y cliente_id no se tocan aunque lleguen');
  await asUser(w.db, w.sin, async () => {
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_editar_campos($1, $2)', [r, '{"fecha":"x"}']), true);
  });
  assert.equal((await w.db.query('select fecha from public.reservas where id = $1', [r])).rows[0].fecha, 'nueva');
});

test('cambiar_estado: sólo los valores declarados', async () => {
  const w = await world({ reservas: ['leer_todas'] }, { reservas: [{ tipo: 'cambiar_estado', columna: 'estado', valores: ['confirmada', 'cancelada'] }] });
  const r = await w.id('reservas', 'fecha', 'a1');
  await asUser(w.db, w.staff, async () => {
    await call(w, 'wyrd_recepcion_reservas_cambiar_estado', r, 'confirmada');
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_cambiar_estado($1, $2)', [r, 'gratis']), true);
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_cambiar_estado($1, $2)', [r, null]), true);
  });
  assert.equal((await w.db.query('select estado from public.reservas where id = $1', [r])).rows[0].estado, 'confirmada');
  await asUser(w.db, w.sin, async () => {
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_cambiar_estado($1, $2)', [r, 'cancelada']), true);
  });
});

test('crear: sólo las columnas declaradas, y el dueño NO se elige', async () => {
  const w = await world({ reservas: ['leer_todas'], notas: ['leer_propias'] }, {
    reservas: [{ tipo: 'crear', columnas: ['cliente_id', 'fecha'] }],
    notas: [{ tipo: 'crear', columnas: ['texto'] }],
  });
  await asUser(w.db, w.staff, async () => {
    await call(w, 'wyrd_recepcion_reservas_crear', JSON.stringify({ cliente_id: w.cBob, fecha: 'nueva' }));
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_crear($1)', [JSON.stringify({ fecha: 'x', estado: 'confirmada' })]), true, 'columna no declarada');
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_crear($1)', ['{}']), true, 'sin datos');
  });
  assert.equal((await w.db.query("select estado from public.reservas where fecha = 'nueva'")).rows[0].estado, 'pendiente', 'el default de la base se respeta');
  // dueño directo: la nota es de quien la crea, no de quien diga el JSON
  await asUser(w.db, w.ana, async () => {
    await call(w, 'wyrd_recepcion_notas_crear', JSON.stringify({ texto: 'mía' }));
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_notas_crear($1)', [JSON.stringify({ texto: 'x', user_id: w.bob })]), true, 'no se elige el dueño');
  });
  assert.equal((await w.db.query("select user_id from public.notas where texto = 'mía'")).rows[0].user_id, w.ana);
  await asUser(w.db, w.sin, async () => {
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_crear($1)', [JSON.stringify({ fecha: 'x' })]), true);
  });
});

test('alcance propio: editar y borrar SÓLO lo suyo (dueño directo y por cadena)', async () => {
  const w = await world({ notas: ['leer_propias'], reservas: ['leer_propias'] }, {
    notas: [{ tipo: 'editar_campos', columnas: ['texto'] }, { tipo: 'borrar' }],
    reservas: [{ tipo: 'editar_campos', columnas: ['fecha'] }, { tipo: 'borrar' }],
  });
  const nAna = await w.id('notas', 'texto', 'n-ana');
  const nBob = await w.id('notas', 'texto', 'n-bob');
  const rAna = await w.id('reservas', 'fecha', 'a1');
  const rBob = await w.id('reservas', 'fecha', 'b1');
  await asUser(w.db, w.ana, async () => {
    await call(w, 'wyrd_recepcion_notas_editar_campos', nAna, '{"texto":"editada"}');
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_notas_editar_campos($1, $2)', [nBob, '{"texto":"ajena"}']), true, 'la nota de Bob no se edita');
    await call(w, 'wyrd_recepcion_reservas_editar_campos', rAna, '{"fecha":"cambiada"}');
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_editar_campos($1, $2)', [rBob, '{"fecha":"ajena"}']), true, 'la reserva de Bob no se edita');
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_notas_borrar($1)', [nBob]), true);
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_borrar($1)', [rBob]), true);
    await call(w, 'wyrd_recepcion_notas_borrar', nAna);
    await call(w, 'wyrd_recepcion_reservas_borrar', rAna);
  });
  assert.equal((await w.db.query('select count(*)::int n from public.notas')).rows[0].n, 1);
  assert.equal((await w.db.query("select texto from public.notas")).rows[0].texto, 'n-bob');
  assert.equal((await w.db.query("select fecha from public.reservas where id = $1", [rBob])).rows[0].fecha, 'b1');
});

test('borrar (todas): borra cualquier fila, y sólo con el rol', async () => {
  const w = await world({ reservas: ['leer_todas'] }, { reservas: [{ tipo: 'borrar' }] });
  const r = await w.id('reservas', 'fecha', 'a1');
  await asUser(w.db, w.sin, async () => assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_borrar($1)', [r]), true));
  await asUser(w.db, w.staff, async () => { await call(w, 'wyrd_recepcion_reservas_borrar', r); });
  assert.equal((await w.db.query('select count(*)::int n from public.reservas')).rows[0].n, 2);
});

test('las funciones no son para anon y no hay acciones que nadie declaró', async () => {
  const w = await world({ reservas: ['leer_todas'] }, { reservas: [{ tipo: 'editar_campos', columnas: ['fecha'] }] });
  const r = await w.id('reservas', 'fecha', 'a1');
  await w.db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
  try {
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_editar_campos($1, $2)', [r, '{"fecha":"x"}']), true);
  } finally { await w.db.exec('reset role'); }
  const fns = (await w.db.query("select proname from pg_proc where proname like 'wyrd\\_recepcion\\_%' order by 1")).rows.map((r) => r.proname);
  assert.deepEqual(fns, ['wyrd_recepcion_reservas_editar_campos']);
});

test('dos roles con nombres distintos conviven sin pisarse (nada depende del nombre)', async () => {
  const w = await world({ reservas: ['leer_todas'] }, { reservas: [{ tipo: 'borrar' }] }, 'recepcion');
  const otro = { rol: 'sub_admin', nombre: 'Sub admin', tablas: { '*': ['leer_todas'] }, acciones: { '*': [{ tipo: 'editar_campos', columnas: '*' }] } };
  await w.db.exec(roleRowSql(otro));
  await w.db.exec([...policiesFor(otro, schemas), ...actionsFor(otro, schemas)].map((p) => p.sql).join('\n'));
  const sub = await addUser(w.db, 'sub@x.com', ['sub_admin']);
  const r = await w.id('reservas', 'fecha', 'a1');
  await asUser(w.db, sub, async () => {
    await call(w, 'wyrd_sub_admin_reservas_editar_campos', r, '{"fecha":"sub","estado":"x"}');
    assert.equal(await rejected(w.db, 'select public.wyrd_recepcion_reservas_borrar($1)', [r]), true, 'las acciones de recepción no son del sub admin');
    assert.equal(await count(w.db, 'public.pagos'), 1, 'sub admin lee todo');
  });
  await asUser(w.db, w.staff, async () => assert.equal(await count(w.db, 'public.pagos'), 0, 'recepción sigue sin pagos'));
  assert.equal((await w.db.query('select fecha, estado from public.reservas where id = $1', [r])).rows[0].estado, 'x');
});

test('ningún rol abre roles, user_roles ni la lista de usuarios', async () => {
  const w = await world({ '*': ['leer_todas'] }, { '*': [{ tipo: 'crear', columnas: '*' }, { tipo: 'editar_campos', columnas: '*' }, { tipo: 'borrar' }] });
  await asUser(w.db, w.staff, async () => {
    assert.equal(await rejected(w.db, "insert into public.user_roles (user_id, role) values ($1, 'admin')", [w.staff]), true);
    assert.equal(await changed(w.db, "update public.user_roles set role = 'admin'"), 0);
    assert.equal(await rejected(w.db, "insert into public.roles (id, nombre) values ('x', 'X')"), true);
    assert.equal(await count(w.db, 'public.user_roles'), 1, 'sólo ve su propio rol');
  });
  const fns = (await w.db.query("select proname from pg_proc where proname like 'wyrd\\_recepcion\\_%'")).rows.map((r) => r.proname);
  assert.ok(fns.every((f) => !/roles/.test(f)), 'ninguna acción sobre roles / user_roles');
});
