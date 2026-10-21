import { test } from 'node:test';
import assert from 'node:assert/strict';
import { policiesFor, roleRowSql } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { isWyrdPolicyDrop, findDestructiveDDL } from '../src/utils/ddlGuard.js';
import { newDb, applyModules, addUser, asUser, count, changed, rejected } from './pgHarness.js';

// 2026-10-21 — roles genéricos: CADA nivel de permiso, con una prueba real de quién ve y quién escribe qué filas.
// Esquema: `notas` (dueño directo: user_id → auth.users), `reservas` (cadena cliente_id → clientes.user_id → auth.users)
// y `pagos` (sin dueño). Dos clientas con sus filas, un usuario con el rol bajo prueba y uno sin rol.
const APP = `
create table public.clientes (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), nombre text);
create table public.reservas (id uuid primary key default gen_random_uuid(), cliente_id uuid references public.clientes(id), fecha text);
create table public.notas (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), texto text);
create table public.pagos (id uuid primary key default gen_random_uuid(), monto numeric);
alter table public.clientes enable row level security;
alter table public.reservas enable row level security;
alter table public.notas enable row level security;
alter table public.pagos enable row level security;
`;
const schemas = tableSchemas([['supabase/migrations/20261021000000_app.sql', APP]]);

async function world(tablas) {
  const db = await newDb();
  await applyModules(db);
  await db.exec(APP);
  const spec = { rol: 'recepcion', nombre: 'Recepción', areas: ['/recepcion'], tablas };
  await db.exec(roleRowSql(spec));
  const policies = policiesFor(spec, schemas);
  const sql = policies.map((p) => p.sql).join('\n');
  await db.exec(sql);
  await db.exec(sql); // re-aplicar: el camino alter policy
  const staff = await addUser(db, 'staff@x.com', ['recepcion']);
  const ana = await addUser(db, 'ana@x.com', ['recepcion']); // también tiene el rol: lo suyo es lo propio
  const bob = await addUser(db, 'bob@x.com', ['recepcion']);
  const sin = await addUser(db, 'sin@x.com', []);
  const cAna = (await db.query("insert into public.clientes (user_id, nombre) values ($1, 'Ana') returning id", [ana])).rows[0].id;
  const cBob = (await db.query("insert into public.clientes (user_id, nombre) values ($1, 'Bob') returning id", [bob])).rows[0].id;
  await db.query("insert into public.reservas (cliente_id, fecha) values ($1, 'a1'), ($1, 'a2'), ($2, 'b1')", [cAna, cBob]);
  await db.query("insert into public.notas (user_id, texto) values ($1, 'n-ana'), ($2, 'n-bob')", [ana, bob]);
  await db.query('insert into public.pagos (monto) values (100)');
  return { db, staff, ana, bob, sin, cAna, cBob, policies };
}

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
  // leer no es escribir
  await asUser(w.db, w.staff, async () => {
    assert.equal(await rejected(w.db, "insert into public.notas (texto) values ('x')"), true);
    assert.equal(await changed(w.db, "update public.notas set texto = 'x'"), 0);
    assert.equal(await changed(w.db, 'delete from public.notas'), 0);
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
  // el puente: Ana lee SU ficha en clientes (hace falta para que la cadena funcione) y no la de Bob
  await asUser(w.db, w.ana, async () => {
    const nombres = (await w.db.query('select nombre from public.clientes')).rows.map((r) => r.nombre);
    assert.deepEqual(nombres, ['Ana']);
  });
});

test('escribir_todas: crea y edita cualquier fila; NO borra; quien no tiene el rol no escribe', async () => {
  const w = await world({ reservas: ['leer_todas', 'escribir_todas'] });
  await asUser(w.db, w.staff, async () => {
    assert.equal(await changed(w.db, "insert into public.reservas (cliente_id, fecha) values ($1, 'nueva')", [w.cBob]), 1);
    assert.equal(await changed(w.db, "update public.reservas set fecha = 'editada' where fecha = 'a1'"), 1);
    assert.equal(await changed(w.db, 'delete from public.reservas'), 0, 'borrar es otro nivel');
  });
  await asUser(w.db, w.sin, async () => {
    assert.equal(await rejected(w.db, "insert into public.reservas (cliente_id, fecha) values ($1, 'x')", [w.cAna]), true);
    assert.equal(await changed(w.db, "update public.reservas set fecha = 'x'"), 0);
  });
});

test('escribir_propias: crea y edita SÓLO lo suyo, y no puede pasar una fila a otra persona', async () => {
  const w = await world({ notas: ['leer_propias', 'escribir_propias'], reservas: ['leer_propias', 'escribir_propias'] });
  await asUser(w.db, w.ana, async () => {
    assert.equal(await changed(w.db, "insert into public.notas (user_id, texto) values ($1, 'mía')", [w.ana]), 1);
    assert.equal(await rejected(w.db, "insert into public.notas (user_id, texto) values ($1, 'a nombre de Bob')", [w.bob]), true);
    assert.equal(await changed(w.db, "update public.notas set texto = 'editada' where texto = 'n-ana'"), 1);
    assert.equal(await changed(w.db, "update public.notas set texto = 'ajena' where texto = 'n-bob'"), 0, 'la de Bob ni se ve ni se edita');
    assert.equal(await rejected(w.db, 'update public.notas set user_id = $1 where texto = $2', [w.bob, 'editada']), true, 'no se la puede regalar a Bob');
    // la cadena: reservas de SU cliente
    assert.equal(await changed(w.db, "insert into public.reservas (cliente_id, fecha) values ($1, 'a3')", [w.cAna]), 1);
    assert.equal(await rejected(w.db, "insert into public.reservas (cliente_id, fecha) values ($1, 'b2')", [w.cBob]), true);
    assert.equal(await changed(w.db, "update public.reservas set fecha = 'ajena' where fecha = 'b1'"), 0);
  });
  await asUser(w.db, w.sin, async () => {
    assert.equal(await rejected(w.db, "insert into public.notas (user_id, texto) values ($1, 'x')", [w.sin]), true, 'sin el rol no escribe ni lo suyo');
  });
});

test('borrar_todas y borrar_propias', async () => {
  const w = await world({ reservas: ['leer_todas', 'borrar_todas'], notas: ['leer_propias', 'borrar_propias'] });
  await asUser(w.db, w.staff, async () => {
    assert.equal(await changed(w.db, "delete from public.reservas where fecha = 'a1'"), 1);
    assert.equal(await changed(w.db, "update public.reservas set fecha = 'x'"), 0, 'borrar no es editar');
  });
  await asUser(w.db, w.ana, async () => {
    assert.equal(await changed(w.db, "delete from public.notas where texto = 'n-bob'"), 0, 'las de Bob no se ven ni se borran');
    assert.equal(await changed(w.db, "delete from public.notas where texto = 'n-ana'"), 1);
  });
  await asUser(w.db, w.sin, async () => assert.equal(await changed(w.db, 'delete from public.reservas'), 0));
});

test('los niveles no se mezclan: sin escribir_* no hay insert ni update aunque tenga leer_todas y borrar_todas', async () => {
  const w = await world({ reservas: ['leer_todas', 'borrar_todas'] });
  await asUser(w.db, w.staff, async () => {
    assert.equal(await rejected(w.db, "insert into public.reservas (cliente_id, fecha) values ($1, 'x')", [w.cAna]), true);
    assert.equal(await changed(w.db, "update public.reservas set fecha = 'x'"), 0);
  });
});

test('quitar un permiso: se quita la política (drop exento de la frase) y el acceso desaparece; lo demás sigue', async () => {
  const w = await world({ reservas: ['leer_todas', 'escribir_todas'] });
  const MIGRATION = 'supabase/migrations/20261021130000_wyrd_roles_recepcion.sql';
  const kept = policiesFor({ rol: 'recepcion', nombre: 'Recepción', tablas: { reservas: ['leer_todas'] } }, schemas).map((p) => p.name);
  const drops = w.policies.filter((p) => !kept.includes(p.name)).map((p) => `drop policy if exists "${p.name}" on public.${p.table};`);
  assert.equal(drops.length, 2, 'escribir_todas = crear + editar');
  for (const d of drops) {
    assert.equal(isWyrdPolicyDrop(d, MIGRATION), true, d);
    assert.deepEqual(findDestructiveDDL(d, MIGRATION), [], 'no pide la frase de borrado');
  }
  await w.db.exec(drops.join('\n'));
  await asUser(w.db, w.staff, async () => {
    assert.equal(await count(w.db, 'public.reservas'), 3, 'sigue leyendo');
    assert.equal(await rejected(w.db, "insert into public.reservas (cliente_id, fecha) values ($1, 'x')", [w.cAna]), true, 'ya no crea');
    assert.equal(await changed(w.db, "update public.reservas set fecha = 'x'"), 0, 'ya no edita');
  });
});

test('ningún nivel abre roles, user_roles ni la lista de usuarios', async () => {
  const w = await world({ reservas: ['leer_todas', 'escribir_todas', 'borrar_todas'], notas: ['leer_propias', 'escribir_propias', 'borrar_propias'] });
  await asUser(w.db, w.staff, async () => {
    assert.equal(await rejected(w.db, "insert into public.user_roles (user_id, role) values ($1, 'admin')", [w.staff]), true);
    assert.equal(await changed(w.db, "update public.user_roles set role = 'admin'"), 0);
    assert.equal(await rejected(w.db, "insert into public.roles (id, nombre) values ('x', 'X')"), true);
    assert.equal(await count(w.db, 'public.user_roles'), 1, 'sólo ve su propio rol');
  });
});
