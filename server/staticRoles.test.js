import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_LEVELS, ROLES_SQL, accessOf, adminOf, adminSql, dbSystemText, planCellUpdate, planDbChange, planRowUpdates, planRowsRead, shapeSchema, SCHEMA_QUERY } from './staticDbChange.js';
import { EXEC_SQL_DDL } from './bootstrapProject.js';
import { newDb, addUser, asAnon, asUser, rejected, count } from './pgHarness.js';
import { DB_HELPER_JS } from './staticDb.js';

// D4 (2026-11-15): administradores de un sitio importado. Aquí se prueba, contra un Postgres real (PGlite imitando Supabase), QUIÉN VE QUÉ:
// visitante sin sesión, usuario A normal y usuario B administrador. Lo que NO cubre PGlite (la API de tablas de Supabase y rpc por HTTP)
// se comprueba en Render con los checks de Samuel.
const col = (name, type = 'text', extra = {}) => ({ name, type, ...extra });
const ACC = { accountsOn: true };
const plan = (change, schema = [], opts = ACC) => planDbChange(change, schema, opts);

async function world() {
  const db = await newDb();
  await db.exec(EXEC_SQL_DDL);
  // Supabase también da execute por defecto sobre las funciones nuevas de public a anon y authenticated: se imita para probar el revoke.
  await db.exec('alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;');
  return db;
}
const exec = (db, sql) => db.query('select public.exec_sql($1) as r', [sql]);
const schemaOf = async (db) => shapeSchema((await exec(db, SCHEMA_QUERY)).rows[0].r);

/** Sitio con roles, una tabla «user» (pedidos, admin manage) y un catálogo con admin read; A normal, B administrador. */
async function site() {
  const db = await world();
  const p = plan({
    accounts: true, roles: true,
    create_tables: [
      { name: 'pedidos', access: 'user', admin_access: 'manage', columns: [col('estado'), col('total', 'integer')] },
      { name: 'notas', access: 'private', admin_access: 'read', columns: [col('texto')] },
    ],
  });
  assert.deepEqual(p.errors, []);
  await exec(db, p.sql);
  const A = await addUser(db, 'a@x.test');
  const B = await addUser(db, 'b@x.test');
  const C = await addUser(db, 'c@x.test');
  await db.query("insert into public.wyrd_roles (user_id, role) values ($1, 'admin')", [B]);   // lo hace el servidor (dueño, llave de servicio)
  await asUser(db, A, () => db.query("insert into public.pedidos (estado, total) values ('nuevo', 10), ('nuevo', 11)"));
  await asUser(db, C, () => db.query("insert into public.pedidos (estado, total) values ('nuevo', 99)"));
  await db.query("insert into public.notas (texto) values ('interna')");
  return { db, A, B, C };
}

// ---------------------------------------------------------------- Postgres real
test('PG real: A (normal) no lee filas ajenas ni las notas de administrador; B (administrador) sí; A sigue viendo solo lo suyo', async () => {
  const { db, A, B } = await site();
  await asUser(db, A, async () => {
    assert.equal(await count(db, 'pedidos'), 2);
    assert.equal(await count(db, 'notas'), 0);
  });
  await asUser(db, B, async () => {
    assert.equal(await count(db, 'pedidos'), 3);      // las de A y la de C
    assert.equal(await count(db, 'notas'), 1);
  });
  await asAnon(db, async () => {
    assert.equal(await count(db, 'pedidos'), 0);      // sin sesión: ninguna regla lo deja pasar (la base contesta vacío)
    assert.equal(await count(db, 'notas'), 0);
  });
});

test('PG real: admin «manage» cambia y borra filas de otros; admin «read» solo lee; A no cambia lo de otros', async () => {
  const { db, A, B, C } = await site();
  await asUser(db, B, async () => {
    assert.equal((await db.query("update public.pedidos set estado = 'enviado' where user_id = $1", [A])).affectedRows, 2);
    assert.equal((await db.query('delete from public.pedidos where user_id = $1', [C])).affectedRows, 1);
    assert.equal((await db.query("update public.notas set texto = 'x'")).affectedRows ?? 0, 0);       // read: no escribe
    assert.equal(await rejected(db, "insert into public.notas (texto) values ('colada')"), true);
    assert.equal((await db.query('delete from public.notas')).affectedRows ?? 0, 0);
  });
  await asUser(db, A, async () => {
    const r = (await db.query('select estado from public.pedidos')).rows;
    assert.deepEqual(r.map((x) => x.estado), ['enviado', 'enviado']);                                // A sigue viendo solo las suyas (ya cambiadas por B)
    assert.equal((await db.query("update public.pedidos set estado = 'x' where user_id = $1", [C])).affectedRows ?? 0, 0);
  });
});

test('PG real: A no puede volverse administrador (insert, upsert, update, delete, rpc, grant, función) ni leer la fila de otro', async () => {
  const { db, A, B } = await site();
  await asUser(db, A, async () => {
    assert.equal(await rejected(db, "insert into public.wyrd_roles (user_id, role) values ($1, 'admin')", [A]), true);
    assert.equal(await rejected(db, "insert into public.wyrd_roles (user_id, role) values ($1, 'admin') on conflict (user_id) do update set role = 'admin'", [A]), true);
    assert.equal(await rejected(db, "update public.wyrd_roles set user_id = $1", [A]), true);
    assert.equal(await rejected(db, 'delete from public.wyrd_roles'), true);
    await db.query('grant all on public.wyrd_roles to authenticated');                              // Postgres solo avisa («no privileges were granted»): no es dueño
    assert.equal(await rejected(db, "create or replace function public.wyrd_is_admin() returns boolean language sql as 'select true'"), true);
    assert.equal(await rejected(db, 'truncate public.wyrd_roles'), true);
    assert.equal((await db.query('select public.wyrd_is_admin() as a')).rows[0].a, false);           // la función contesta, pero false
    assert.equal(await count(db, 'wyrd_roles'), 0);                                                  // no ve la fila de B
  });
  await asUser(db, B, async () => {
    assert.equal(await count(db, 'wyrd_roles'), 1);                                                  // B ve solo la suya
    assert.equal((await db.query('select public.wyrd_is_admin() as a')).rows[0].a, true);
    assert.equal(await rejected(db, "insert into public.wyrd_roles (user_id, role) values ($1, 'admin')", [B]), true);   // ni siquiera un administrador escribe aquí
    assert.equal(await rejected(db, 'delete from public.wyrd_roles'), true);
  });
  assert.equal(await count(db, 'wyrd_roles'), 1);
  assert.equal((await db.query("select count(*)::int n from public.wyrd_roles where user_id = $1", [A])).rows[0].n, 0);
});

test('PG real: el visitante sin sesión no lee wyrd_roles ni ejecuta wyrd_is_admin', async () => {
  const { db } = await site();
  await asAnon(db, async () => {
    assert.equal(await rejected(db, 'select * from public.wyrd_roles'), true);
    assert.equal(await rejected(db, 'select public.wyrd_is_admin()'), true);
    assert.equal(await rejected(db, "insert into public.wyrd_roles (user_id, role) values (gen_random_uuid(), 'admin')"), true);
  });
});

test('PG real: quitarle la placa a B corta su acceso en la SIGUIENTE consulta, sin cerrar sesión', async () => {
  const { db, B } = await site();
  await asUser(db, B, async () => {
    assert.equal(await count(db, 'pedidos'), 3);
    await db.exec('reset role');                                  // el dueño quita la placa (llave de servicio)
    await db.query('delete from public.wyrd_roles where user_id = $1', [B]);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${B}', false);`);   // MISMA sesión
    assert.equal(await count(db, 'pedidos'), 0);
    assert.equal(await count(db, 'notas'), 0);
    assert.equal((await db.query('select public.wyrd_is_admin() as a')).rows[0].a, false);
  });
});

test('PG real: borrar a un usuario borra su placa (on delete cascade); bajar el nivel quita las reglas y la marca', async () => {
  const { db, B } = await site();
  await db.query('delete from auth.users where id = $1', [B]);
  assert.equal(await count(db, 'wyrd_roles'), 0);

  const s = await schemaOf(await (async () => { const d = await world(); await exec(d, plan({ accounts: true, roles: true, create_tables: [{ name: 'p', access: 'private', admin_access: 'manage', columns: [col('a')] }] }).sql); return d; })());
  assert.deepEqual(s.map((t) => [t.name, t.admin]), [['p', 'manage']]);
  assert.equal(s.rolesOn, true);

  const d2 = await world();
  await exec(d2, plan({ accounts: true, roles: true, create_tables: [{ name: 'p', access: 'catalog', admin_access: 'manage', columns: [col('a')] }] }).sql);
  await exec(d2, adminSql('p', 'read'));
  let t = (await schemaOf(d2))[0];
  assert.deepEqual([t.access, t.admin], ['catalog', 'read']);                       // la marca del modo sobrevive
  assert.deepEqual((await d2.query("select policyname from pg_policies where tablename = 'p' order by 1")).rows.map((r) => r.policyname), ['wyrd_admin_select', 'wyrd_public_read']);
  await exec(d2, adminSql('p', 'none'));
  t = (await schemaOf(d2))[0];
  assert.deepEqual([t.access, t.admin], ['catalog', 'none']);
  assert.deepEqual((await d2.query("select policyname from pg_policies where tablename = 'p'")).rows.map((r) => r.policyname), ['wyrd_public_read']);
  assert.equal((await d2.query("select obj_description('public.p'::regclass, 'pg_class') c")).rows[0].c, 'wyrd:access=catalog wyrd:read=public');
});

test('PG real: ROLES_SQL es idempotente; la función tiene search_path fijo y la regla de wyrd_roles no la llama (sin círculo)', async () => {
  const db = await world();
  await exec(db, ROLES_SQL);
  await exec(db, ROLES_SQL);
  const fn = (await db.query("select prosecdef, provolatile, proconfig from pg_proc where proname = 'wyrd_is_admin'")).rows[0];
  assert.equal(fn.prosecdef, true);
  assert.equal(fn.provolatile, 's');
  assert.match(String(fn.proconfig), /search_path=""/);
  const pol = (await db.query("select policyname, cmd, qual from pg_policies where tablename = 'wyrd_roles'")).rows;
  assert.deepEqual(pol.map((p) => [p.policyname, p.cmd]), [['wyrd_roles_self_read', 'SELECT']]);
  assert.doesNotMatch(pol[0].qual, /wyrd_is_admin/);
});

// ---------------------------------------------------------------- el plan (validación)
test('el modelo no puede tocar tablas wyrd_*: no aparecen en el esquema y todas las herramientas las rechazan', () => {
  const rows = [
    { table_name: 'wyrd_roles', comment: null, columns: [{ name: 'user_id', type: 'uuid', required: true }, { name: 'role', type: 'text', required: true }] },
    { table_name: 'pedidos', comment: 'wyrd:access=private', columns: [{ name: 'a', type: 'text', required: false }] },
  ];
  const schema = shapeSchema(rows);
  assert.deepEqual(schema.map((t) => t.name), ['pedidos']);
  assert.equal(schema.rolesOn, true);
  assert.equal(shapeSchema([rows[1]]).rolesOn, false);
  const uid = '123e4567-e89b-42d3-a456-426614174000';
  assert.match(plan({ insert_rows: [{ table: 'wyrd_roles', rows: [{ user_id: uid, role: 'admin' }] }] }, schema).errors.join(), /does not exist/);
  assert.match(plan({ add_columns: [{ table: 'wyrd_roles', columns: [col('x')] }] }, schema).errors.join(), /does not exist/);
  assert.match(plan({ roles: true, set_admin_access: [{ table: 'wyrd_roles', level: 'manage' }] }, schema).errors.join(), /does not exist/);
  assert.match(plan({ create_tables: [{ name: 'wyrd_roles', access: 'private', columns: [col('a')] }] }, schema).errors.join(), /pg_ or wyrd_/);
  assert.match(plan({ create_tables: [{ name: 'ok', access: 'private', columns: [col('a', 'uuid', { references: 'wyrd_roles' })] }] }, schema).errors.join(), /does not exist/);
  assert.match(planRowsRead({ table: 'wyrd_roles' }, schema).error, /does not exist/);
  assert.match(planRowUpdates({ table: 'wyrd_roles', changes: [{ id: uid, set: { role: 'admin' } }] }, schema).errors.join(), /does not exist/);
  assert.equal(planCellUpdate({ table: 'wyrd_roles', id: uid, column: 'role', value: 'admin' }, schema).code, 'NO_TABLE');
});

test('«roles»: true es obligatorio si una tabla usa admin_access o hay set_admin_access, y necesita cuentas', () => {
  const t = (extra = {}) => ({ name: 'pedidos', access: 'private', columns: [col('a')], ...extra });
  assert.match(plan({ create_tables: [t({ admin_access: 'read' })] }).errors.join(), /needs "roles": true/);
  assert.match(plan({ create_tables: [t({ admin_access: 'read' })], roles: true }, [], { accountsOn: false }).errors.join(), /need accounts/);
  assert.deepEqual(plan({ create_tables: [t({ admin_access: 'read' })], roles: true, accounts: true }, [], { accountsOn: false }).errors, []);
  assert.deepEqual(plan({ create_tables: [t({ admin_access: 'none' })] }).errors, []);                // 'none' no necesita roles
  assert.deepEqual(plan({ create_tables: [t()] }).errors, []);
  assert.match(plan({ create_tables: [t({ admin_access: 'todo' })], roles: true }).errors.join(), /admin_access must be one of/);
  assert.match(plan({ roles: false }).errors.join(), /roles can only be true/);
  assert.match(plan({ roles: true, set_admin_access: [{ table: 'x', level: 'read' }] }).errors.join(), /does not exist/);
  const p = plan({ roles: true });                                                                     // solo encender roles es válido
  assert.deepEqual(p.errors, []);
  assert.equal(p.roles, true);
  assert.ok(p.sql.startsWith('create table if not exists public.wyrd_roles'));
  assert.equal(plan({ create_tables: [t()] }).roles, false);
});

test('set_admin_access: solo SUBE (none→read→manage), solo tablas existentes, una vez por tabla', () => {
  const schema = shapeSchema([
    { table_name: 'a', comment: 'wyrd:access=private', columns: [] },
    { table_name: 'b', comment: 'wyrd:access=private wyrd:admin=read', columns: [] },
    { table_name: 'c', comment: 'wyrd:access=private wyrd:admin=manage', columns: [] },
  ]);
  const up = (table, level) => plan({ roles: true, set_admin_access: [{ table, level }] }, schema);
  assert.deepEqual(up('a', 'read').errors, []);
  assert.deepEqual(up('a', 'manage').errors, []);
  assert.deepEqual(up('b', 'manage').errors, []);
  assert.match(up('b', 'read').errors.join(), /can only go UP/);
  assert.match(up('c', 'read').errors.join(), /can only go UP/);
  assert.match(up('c', 'manage').errors.join(), /can only go UP/);
  assert.match(up('b', 'none').errors.join(), /level must be/);
  assert.match(up('zzz', 'read').errors.join(), /does not exist/);
  assert.match(plan({ roles: true, set_admin_access: [{ table: 'a', level: 'read' }, { table: 'a', level: 'manage' }] }, schema).errors.join(), /repeated/);
  assert.match(plan({ roles: true, create_tables: [{ name: 'n', access: 'private', columns: [col('a')] }], set_admin_access: [{ table: 'n', level: 'read' }] }, schema).errors.join(), /does not exist/);
  const p = up('a', 'read');
  assert.deepEqual(p.changed, [{ table: 'a', action: 'admin_access', level: 'read' }]);
  assert.match(p.sql, /create policy wyrd_admin_select on public\."a" for select to authenticated using \(public\.wyrd_is_admin\(\)\);/);
  assert.doesNotMatch(p.sql, /wyrd_admin_(insert|update|delete) on public\."a" for/);
  // roles van antes de las reglas que llaman a la función
  assert.ok(p.sql.indexOf('create or replace function public.wyrd_is_admin') < p.sql.indexOf('create policy wyrd_admin_select'));
});

test('reglas por nivel en cada modo: manage trae insert/update/delete con la función; read solo select; ninguno usa anon', () => {
  for (const access of ['catalog', 'inbox', 'private', 'user', 'members']) {
    const cols = [col('a')];
    const read = plan({ roles: true, create_tables: [{ name: 't', access, admin_access: 'read', columns: cols }], accounts: true }).sql;
    const manage = plan({ roles: true, create_tables: [{ name: 't', access, admin_access: 'manage', columns: cols }], accounts: true }).sql;
    assert.match(read, /wyrd_admin_select/, access);
    assert.doesNotMatch(read, /create policy wyrd_admin_(insert|update|delete)/, access);
    for (const a of ['select', 'insert', 'update', 'delete']) assert.match(manage, new RegExp(`create policy wyrd_admin_${a} on public\\."t" for ${a} to authenticated`), access);
    assert.match(manage, /for update to authenticated using \(public\.wyrd_is_admin\(\)\) with check \(public\.wyrd_is_admin\(\)\)/);
    assert.match(manage, /for insert to authenticated with check \(public\.wyrd_is_admin\(\)\)/);
    assert.doesNotMatch(manage.replace(/revoke[^\n]*\n/g, ''), /wyrd_admin[^\n]* to [^\n]*anon/, access);
    // el modo sigue donde estaba (las reglas del modo no se tocan)
    assert.match(manage, new RegExp(`wyrd:access=${access}`));
  }
  assert.equal(accessOf({ comment: 'wyrd:access=user wyrd:admin=manage' }), 'user');
  assert.equal(adminOf('wyrd:access=user wyrd:admin=manage'), 'manage');
  assert.equal(adminOf('wyrd:access=user'), 'none');
  assert.equal(adminOf(null), 'none');
  assert.deepEqual(ADMIN_LEVELS, ['none', 'read', 'manage']);
});

test('el barrido de protección por fila no borra reglas wyrd_admin_* (solo crea RLS y wyrd_public_read)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const sweep = src.slice(src.indexOf('RLS_SWEEP_SQL = `'), src.indexOf('$wyrd_rls$;', src.indexOf('RLS_SWEEP_SQL = `') + 40));
  assert.doesNotMatch(sweep, /drop policy/i);
  assert.doesNotMatch(sweep, /wyrd_admin/);
});

// ---------------------------------------------------------------- texto del editor y ayudante del navegador
test('el editor: reglas de administrador en el prompt, nivel por tabla en el esquema y la línea fija del resumen', () => {
  const t = dbSystemText({ ready: true, schema: [{ name: 'pedidos', access: 'user', admin: 'manage', columns: [] }], accounts: true, roles: true });
  assert.match(t, /pedidos \[user, admins manage\]/);
  assert.match(t, /Roles are currently ON/);
  assert.match(t, /wyrdAuth\.isAdmin\(\)/);
  assert.match(t, /HIDING IS NOT PROTECTING/);
  assert.match(t, /LOWEST level/);
  assert.match(t, /Marca quién es administrador en Ajustes → Base de datos → Usuarios\./);
  assert.match(t, /never write to wyrd_roles/);
  assert.match(dbSystemText({ ready: true, schema: [], accounts: true }), /Roles are currently OFF/);
  assert.doesNotMatch(t, /service_role|SERVICE_ROLE|eyJ/);
});

test('wyrdAuth.isAdmin: false sin sesión y ante cualquier fallo; true solo si SU fila dice admin; no guarda nada', async () => {
  const run = async (session, q) => {
    const w = { WYRD_DB: { url: 'https://x.supabase.co', key: 'k' }, supabase: {}, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, location: { hash: '', origin: 'https://s.test', pathname: '/', search: '' }, self: null, top: null };
    w.self = w; w.top = w;
    const asked = [];
    w.supabase.createClient = () => ({
      auth: { getSession: () => (session === 'throws' ? Promise.reject(new Error('x')) : Promise.resolve({ data: { session } })) },
      from: (t) => ({ select: () => ({ eq: (c, v) => ({ maybeSingle: () => { asked.push([t, c, v]); return Promise.resolve(q); } }) }) }),
    });
    new Function('window', DB_HELPER_JS)(w);
    return { value: await w.wyrdAuth.isAdmin(), asked };
  };
  assert.deepEqual(await run(null, { data: { role: 'admin' } }), { value: false, asked: [] });                    // sin sesión: ni pregunta
  assert.equal((await run('throws', { data: { role: 'admin' } })).value, false);
  const S = { user: { id: 'u-1' } };
  const yes = await run(S, { data: { role: 'admin' }, error: null });
  assert.equal(yes.value, true);
  assert.deepEqual(yes.asked, [['wyrd_roles', 'user_id', 'u-1']]);                                                 // solo SU fila
  assert.equal((await run(S, { data: null, error: null })).value, false);
  assert.equal((await run(S, { data: { role: 'admin' }, error: { message: 'boom' } })).value, false);
  assert.equal((await run(S, { data: { role: 'otro' }, error: null })).value, false);
});
