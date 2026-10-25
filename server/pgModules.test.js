import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODULES } from '../src/services/modules/catalog.js';
import { newDb, applyModules, addUser, asUser, asAnon, count, rejected } from './pgHarness.js';

// 2026-10-21 — el SQL de TODOS los módulos del catálogo contra un Postgres real. Cuando llegue la tienda, entra sola:
// estas pruebas recorren MODULES, no un módulo con nombre.

// Sólo los módulos con SQL fijo: el de admin-panel genera su política por proyecto (la prueba es pgAdminPanel.test.js).
for (const m of MODULES.filter((x) => x.sql.length > 0)) {
  test(`módulo ${m.id}: su SQL, en orden, corre sin error en una base nueva`, async () => {
    const db = await newDb();
    await applyModules(db);
    assert.ok(m.sql.length > 0);
  });

  test(`módulo ${m.id}: cada migración se puede aplicar dos veces seguidas (idempotente)`, async () => {
    for (let i = 0; i < m.sql.length; i += 1) {
      const db = await newDb();
      for (let j = 0; j <= i; j += 1) await db.exec(m.sql[j].content);
      await db.exec(m.sql[i].content); // la misma otra vez: un "Aplicar" repetido no rompe nada
    }
  });
}

// --- Cuentas 2.0.0: el estado final y quién puede qué -------------------------------------------------------------

test('cuentas, proyecto NUEVO: admin y cliente en roles, rol como texto con llave, has_role funciona', async () => {
  const db = await newDb();
  await applyModules(db);
  assert.deepEqual((await db.query('select id from public.roles order by id')).rows.map((r) => r.id), ['admin', 'cliente']);
  assert.equal((await db.query("select data_type from information_schema.columns where table_name = 'user_roles' and column_name = 'role'")).rows[0].data_type, 'text');
  const admin = await addUser(db, 'a@x.com', ['admin']);
  assert.deepEqual((await db.query('select public.has_role($1, $2) a, public.has_role($1, $3) c', [admin, 'admin', 'cliente'])).rows[0], { a: true, c: false });
  // un rol que no está en roles no se puede asignar
  assert.equal(await rejected(db, 'insert into public.user_roles (user_id, role) values ($1, $2)', [admin, 'inventado']), true);
  // y un rol con roles asignados no se borra en silencio
  assert.equal(await rejected(db, "delete from public.roles where id = 'admin'"), true);
});

test('cuentas: nadie escribe roles ni user_roles desde el navegador; roles se lee con sesión, user_roles sólo lo propio', async () => {
  const db = await newDb();
  await applyModules(db);
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  const bob = await addUser(db, 'bob@x.com', ['cliente']);
  await asUser(db, ana, async () => {
    assert.equal(await count(db, 'public.roles'), 2, 'con sesión se leen los roles');
    assert.equal(await count(db, 'public.user_roles'), 1, 'cada usuario lee sus propios roles');
    assert.equal(await rejected(db, "insert into public.roles (id, nombre) values ('x', 'X')"), true);
    assert.equal(await rejected(db, "update public.roles set nombre = 'Hackeado'"), false); // RLS: 0 filas, no error
    assert.equal((await db.query("select count(*)::int n from public.roles where nombre = 'Hackeado'")).rows[0].n, 0);
    assert.equal(await rejected(db, 'insert into public.user_roles (user_id, role) values ($1, $2)', [ana, 'admin']), true);
    assert.equal((await db.query("update public.user_roles set role = 'admin' where user_id = $1", [ana])).affectedRows, 0);
    assert.equal((await db.query('delete from public.user_roles where user_id = $1', [bob])).affectedRows, 0);
  });
  await asAnon(db, async () => {
    assert.equal(await count(db, 'public.roles'), 0, 'un visitante sin sesión no ve ni la lista de roles');
    assert.equal(await count(db, 'public.user_roles'), 0);
  });
});

test('cuentas, proyecto VIEJO (módulo 1.0 con enum, usuarios y un rol propio): la 2.0.0 conserva todo y las políticas viejas siguen', async () => {
  const [v1, v2] = MODULES.find((m) => m.id === 'accounts').sql.map((s) => s.content);
  const db = await newDb();
  await db.exec(v1);
  await db.exec("alter type public.app_role add value if not exists 'empleado'");
  const duena = await addUser(db, 'duena@x.com', ['admin', 'empleado']);
  const otra = await addUser(db, 'otra@x.com', ['cliente']);
  // una política que la IA escribió contra has_role(uuid, app_role) en su día
  await db.exec(`create table public.clientes (id uuid primary key default gen_random_uuid(), nombre text);
alter table public.clientes enable row level security;
create policy "admins" on public.clientes for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));`);
  await db.exec(v2);
  assert.deepEqual((await db.query('select id from public.roles order by id')).rows.map((r) => r.id), ['admin', 'cliente', 'empleado']);
  assert.deepEqual((await db.query('select user_id, role from public.user_roles order by role')).rows.map((r) => r.role), ['admin', 'cliente', 'empleado']);
  await asUser(db, duena, async () => {
    assert.equal((await db.query("insert into public.clientes (nombre) values ('Ana')")).affectedRows, 1, 'la política vieja sigue dejando entrar al admin');
  });
  await asUser(db, otra, async () => {
    assert.equal(await rejected(db, "insert into public.clientes (nombre) values ('Intruso')"), true, 'y sigue cerrada a los demás');
  });
});

// --- Cuentas 2.1.0: «cliente» automático al confirmar el correo -----------------------------------------------------

const roleRows = async (db, id) => (await db.query('select role from public.user_roles where user_id = $1 order by role', [id])).rows.map((r) => r.role);
const confirm = (db, id) => db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]);

test('crear cuenta: sin rol mientras no confirma; al confirmar recibe «cliente» y ve sus roles con su sesión', async () => {
  const db = await newDb();
  await applyModules(db);
  const ana = await addUser(db, 'ana@x.com');
  assert.deepEqual(await roleRows(db, ana), []);
  await confirm(db, ana);
  assert.deepEqual(await roleRows(db, ana), ['cliente']);
  await asUser(db, ana, async () => {
    assert.equal((await db.query("select public.has_role($1, 'cliente') c, public.has_role($1, 'admin') a", [ana])).rows[0].c, true);
    assert.equal((await db.query("select public.has_role($1, 'admin') a", [ana])).rows[0].a, false);
  });
});

test('cuenta creada por el dueño (ya confirmada desde el inicio) NO recibe «cliente» de más', async () => {
  const db = await newDb();
  await applyModules(db);
  const id = (await db.query("insert into auth.users (email, email_confirmed_at) values ('duena@x.com', now()) returning id")).rows[0].id;
  await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [id]);
  await db.query("update auth.users set email_confirmed_at = now() + interval '1 day' where id = $1", [id]);
  assert.deepEqual(await roleRows(db, id), ['admin'], 'cambiar la fecha de una cuenta ya confirmada no dispara nada');
});

test('quien ya tiene un rol no recibe «cliente» al confirmar; confirmar dos veces no duplica; un cambio de correo no dispara', async () => {
  const db = await newDb();
  await applyModules(db);
  const adm = await addUser(db, 'adm@x.com', ['admin']);
  await confirm(db, adm);
  assert.deepEqual(await roleRows(db, adm), ['admin']);
  const bea = await addUser(db, 'bea@x.com');
  await confirm(db, bea);
  await confirm(db, bea);
  await db.query("update auth.users set email = 'otro@x.com' where id = $1", [bea]);
  assert.deepEqual(await roleRows(db, bea), ['cliente']);
  // y si el dueño le quita el rol a bea, un cambio de correo posterior no se lo devuelve
  await db.query('delete from public.user_roles where user_id = $1', [bea]);
  await db.query("update auth.users set email = 'otro2@x.com' where id = $1", [bea]);
  assert.deepEqual(await roleRows(db, bea), []);
});

test('la función del disparador no la llama nadie (ni visitante ni cliente), y no se puede usar para darse otro rol', async () => {
  const db = await newDb();
  await applyModules(db);
  const ana = await addUser(db, 'ana@x.com');
  assert.equal(await rejected(db, 'select public.wyrd_assign_cliente_on_confirm()'), true, 'el dueño de la base tampoco: es función de disparador');
  await asAnon(db, async () => assert.equal(await rejected(db, 'select public.wyrd_assign_cliente_on_confirm()'), true));
  await asUser(db, ana, async () => {
    assert.equal(await rejected(db, 'select public.wyrd_assign_cliente_on_confirm()'), true);
    assert.equal(await rejected(db, "insert into public.user_roles (user_id, role) values ($1, 'admin')", [ana]), true);
  });
  assert.deepEqual(await roleRows(db, ana), []);
  const fn = (await db.query("select prosecdef, proconfig from pg_proc where proname = 'wyrd_assign_cliente_on_confirm'")).rows[0];
  assert.equal(fn.prosecdef, true);
  assert.ok(fn.proconfig.includes('search_path=public'));
});

test('proyecto con la 2.0.0 ya aplicada: la 2.1.0 se suma sin tocar usuarios ni roles, y reaplicarla no duplica el disparador', async () => {
  const db = await newDb();
  const sql = MODULES.find((m) => m.id === 'accounts').sql.map((s) => s.content);
  for (const s of sql.slice(0, 2)) await db.exec(s);
  const duena = await addUser(db, 'duena@x.com', ['admin']);
  await db.exec(sql[2]);
  await db.exec(sql[2]);
  assert.deepEqual(await roleRows(db, duena), ['admin']);
  assert.equal((await db.query("select count(*)::int n from pg_trigger where tgname = 'wyrd_assign_cliente_on_confirm'")).rows[0].n, 1);
});
