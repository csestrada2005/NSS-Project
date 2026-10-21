import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRoleSpec, policiesFor, ownerChain, roleRowSql, isNewRoleRequest, splitSqlStatements, stripRoleTableWrites, knownRoles, policyName,
} from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';

// 2026-10-21 — roles genéricos, fase 1: vocabulario de permisos y plantillas de políticas.
const SQL = `
create table public.clientes (id uuid primary key, user_id uuid references auth.users(id), nombre text);
create table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id), fecha date);
create table public.pagos (id uuid primary key, monto numeric);
create table public.notas (id uuid primary key, user_id uuid references auth.users(id), texto text);
`;
const schemas = tableSchemas([['supabase/migrations/20261021000000_x.sql', SQL]]);
const RECEPCION = {
  rol: 'recepcion', nombre: 'Recepción', areas: ['/recepcion'],
  tablas: { reservas: ['leer_todas', 'escribir_todas'], clientes: ['leer_todas'], pagos: [] },
};

test('la cadena hacia auth.users: directa, vía cliente_id → clientes.user_id, o ninguna', () => {
  assert.deepEqual(ownerChain('notas', schemas), { kind: 'direct', column: 'user_id' });
  assert.deepEqual(ownerChain('reservas', schemas), { kind: 'chain', column: 'cliente_id', table: 'clientes', ownerColumn: 'user_id' });
  assert.equal(ownerChain('pagos', schemas), null);
  assert.equal(ownerChain('no_existe', schemas), null);
});

test('una especificación válida pasa; admin no se modifica; roles/user_roles/auth están vedados', () => {
  assert.deepEqual(validateRoleSpec(RECEPCION, { schemas }), { ok: true, errors: [], ask: [] });
  const codes = (spec) => validateRoleSpec(spec, { schemas }).errors.map((e) => e.code);
  assert.deepEqual(codes({ ...RECEPCION, rol: 'admin' }), ['admin_is_fixed']);
  assert.deepEqual(codes({ ...RECEPCION, rol: 'Mi Rol' }), ['bad_role_id']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { roles: ['leer_todas'] } }), ['forbidden_table']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { user_roles: ['escribir_todas'] } }), ['forbidden_table']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { 'auth.users': ['leer_todas'] } }), ['forbidden_table']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { reservas: ['borrar_todo'] } }), ['bad_level']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { fantasma: ['leer_todas'] } }), ['unknown_table']);
  assert.deepEqual(codes({ ...RECEPCION, areas: ['/admin'] }), ['bad_area']);
  assert.deepEqual(codes({ ...RECEPCION, areas: ['recepcion'] }), ['bad_area']);
  assert.deepEqual(codes({ ...RECEPCION, nombre: '' }), ['bad_name']);
  assert.deepEqual(codes(null), ['bad_spec']);
});

test('un permiso _propias en una tabla sin cadena hacia auth.users se PREGUNTA, no se inventa la columna', () => {
  const spec = { ...RECEPCION, tablas: { pagos: ['leer_propias'], notas: ['leer_propias'] } };
  const v = validateRoleSpec(spec, { schemas });
  assert.equal(v.ok, true);
  assert.deepEqual(v.ask, [{ table: 'pagos', level: 'leer_propias' }]);
  // y no genera la política de esa tabla
  assert.deepEqual(policiesFor(spec, schemas).map((p) => p.name), ['wyrd_recepcion_notas_leer_propias']);
  // la cadena cliente_id → clientes.user_id: el rol también lee SU ficha en clientes (la subconsulta pasa por RLS)
  const chain = policiesFor({ ...RECEPCION, tablas: { reservas: ['leer_propias'] } }, schemas);
  assert.deepEqual(chain.map((p) => p.name), ['wyrd_recepcion_reservas_leer_propias', 'wyrd_recepcion_clientes_leer_propias']);
  assert.match(chain[1].sql, /has_role\(auth\.uid\(\), 'recepcion'\) and user_id = auth\.uid\(\)/);
  // si el rol ya lee clientes (leer_todas), no se repite
  const already = policiesFor({ ...RECEPCION, tablas: { reservas: ['leer_propias'], clientes: ['leer_todas'] } }, schemas).map((p) => p.name);
  assert.deepEqual(already, ['wyrd_recepcion_reservas_leer_propias', 'wyrd_recepcion_clientes_leer_todas']);
});

test('plantillas: un nombre fijo por nivel; escribir = crear + editar; _propias llevan la cadena', () => {
  const ps = policiesFor(RECEPCION, schemas);
  assert.deepEqual(ps.map((p) => p.name), [
    'wyrd_recepcion_reservas_leer_todas',
    'wyrd_recepcion_reservas_escribir_todas_crear',
    'wyrd_recepcion_reservas_escribir_todas_editar',
    'wyrd_recepcion_clientes_leer_todas',
  ]);
  assert.equal(policyName('recepcion', 'reservas', 'leer_todas'), 'wyrd_recepcion_reservas_leer_todas');
  assert.ok(ps.every((p) => !/\bdrop\b/i.test(p.sql)), 'nunca DROP (pediría la frase de borrado)');
  assert.ok(ps.every((p) => /alter policy/.test(p.sql) && /create policy/.test(p.sql)), 'alter si existe, create si no');
  const own = policiesFor({ ...RECEPCION, tablas: { reservas: ['leer_propias', 'borrar_propias'] } }, schemas).map((p) => p.sql).join('\n');
  assert.match(own, /public\.has_role\(auth\.uid\(\), 'recepcion'\) and cliente_id in \(select id from public\.clientes where user_id = auth\.uid\(\)\)/);
  assert.match(own, /for delete/);
  const direct = policiesFor({ ...RECEPCION, tablas: { notas: ['escribir_propias'] } }, schemas).map((p) => p.sql).join('\n');
  assert.match(direct, /user_id = auth\.uid\(\)/);
  assert.match(direct, /for insert[\s\S]*with check/);
  // especificación inválida → ninguna política
  assert.deepEqual(policiesFor({ ...RECEPCION, tablas: { roles: ['leer_todas'] } }, schemas), []);
});

test('el registro del rol escapa comillas', () => {
  assert.match(roleRowSql({ rol: 'recepcion', nombre: "Recepción d'oro" }), /values \('recepcion', 'Recepción d''oro'\)/);
});

test('A7: pedir un rol nuevo se reconoce; admin y cliente no; una frase normal tampoco', () => {
  for (const yes of ['crea un rol llamado recepcion', 'Quiero un nuevo rol de empleado', 'agrega el rol de recepción', 'add a new role called staff', 'create a role for receptionist', 'necesito un rol para contadores']) {
    assert.equal(isNewRoleRequest(yes), true, yes);
  }
  for (const no of ['crea un rol de administrador', 'agrega el rol cliente', 'create an admin role', 'quiero cambiar el color del botón', 'el rol del admin ve las reservas', 'agrega una página de servicios']) {
    assert.equal(isNewRoleRequest(no), false, no);
  }
});

test('A5: lo que la IA escribe en roles / user_roles se quita; el resto de la migración queda', () => {
  const sql = `create table public.clientes (id uuid primary key);
insert into public.roles (id, nombre) values ('empleado', 'Empleado');
INSERT INTO user_roles (user_id, role) VALUES ('x', 'admin');
update public.user_roles set role = 'admin';
delete from public.roles where id = 'cliente';
alter table public.roles disable row level security;
create policy "abre" on public.user_roles for insert to authenticated with check (true);
grant all on public.roles to anon;
do $$ begin insert into public.roles (id, nombre) values ('x', 'X'); end $$;
create table public.citas (id uuid primary key, nota text); -- sigue
create policy "ok" on public.citas for select to authenticated using (public.has_role(auth.uid(), 'admin'));`;
  const r = stripRoleTableWrites(sql);
  assert.equal(r.removed.length, 8);
  assert.match(r.sql, /create table public\.clientes/);
  assert.match(r.sql, /create table public\.citas/);
  assert.match(r.sql, /create policy "ok" on public\.citas/);
  assert.ok(!/roles/.test(r.sql.replace(/has_role/g, '')), r.sql);
  assert.equal(stripRoleTableWrites('create table public.a (id int);').sql, 'create table public.a (id int);');
  // una función con $$ y ; adentro no parte la sentencia
  assert.equal(splitSqlStatements("create function f() returns int language sql as $$ select 1; $$;\nselect 2;").length, 2);
});

test('A5: los roles conocidos salen de admin, cliente, lo insertado en roles y el enum de antes', () => {
  const known = knownRoles([
    "insert into public.roles (id, nombre) values ('recepcion', 'Recepción'), ('contador', 'Contador') on conflict (id) do nothing;",
    "create type public.app_role as enum ('admin', 'cliente', 'empleado');",
    "alter type public.app_role add value if not exists 'chofer';",
  ]);
  assert.deepEqual([...known].sort(), ['admin', 'chofer', 'cliente', 'contador', 'empleado', 'recepcion']);
});
