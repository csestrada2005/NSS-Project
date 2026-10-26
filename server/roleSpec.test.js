import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRoleSpec, policiesFor, actionsFor, resolveSpec, ownerChain, roleRowSql, isNewRoleRequest, splitSqlStatements, stripRoleTableWrites, knownRoles, policyName,
} from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';

// 2026-10-21 — roles genéricos, fase 1: vocabulario de permisos y plantillas de políticas.
// 2026-10-26 — fase 2: la escritura es por ACCIONES (funciones), nunca por política; nada depende del nombre del rol.
const SQL = `
create table public.clientes (id uuid primary key, user_id uuid references auth.users(id), nombre text);
create table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id), fecha date);
create table public.pagos (id uuid primary key, monto numeric);
create table public.notas (id uuid primary key, user_id uuid references auth.users(id), texto text);
`;
const schemas = tableSchemas([['supabase/migrations/20261021000000_x.sql', SQL]]);
const RECEPCION = {
  rol: 'recepcion', nombre: 'Recepción', areas: ['/recepcion'],
  tablas: { reservas: ['leer_todas'], clientes: ['leer_todas'], pagos: [] },
  acciones: { reservas: [{ tipo: 'editar_campos', columnas: ['fecha'] }] },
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
  assert.deepEqual(codes({ ...RECEPCION, tablas: { roles: ['leer_todas'] }, acciones: undefined }), ['forbidden_table']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { user_roles: ['leer_todas'] }, acciones: undefined }), ['forbidden_table']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { 'auth.users': ['leer_todas'] }, acciones: undefined }), ['forbidden_table']);
  assert.deepEqual(codes({ ...RECEPCION, tablas: { fantasma: ['leer_todas'] }, acciones: undefined }), ['unknown_table']);
  assert.deepEqual(codes({ ...RECEPCION, areas: ['/admin'] }), ['bad_area']);
  assert.deepEqual(codes({ ...RECEPCION, areas: ['recepcion'] }), ['bad_area']);
  assert.deepEqual(codes({ ...RECEPCION, nombre: '' }), ['bad_name']);
  assert.deepEqual(codes(null), ['bad_spec']);
});

test('un permiso _propias en una tabla sin cadena hacia auth.users se PREGUNTA, no se inventa la columna', () => {
  const spec = { ...RECEPCION, acciones: undefined, tablas: { pagos: ['leer_propias'], notas: ['leer_propias'] } };
  const v = validateRoleSpec(spec, { schemas });
  assert.equal(v.ok, true);
  assert.deepEqual(v.ask, [{ table: 'pagos', level: 'leer_propias' }]);
  // y no genera la política de esa tabla
  assert.deepEqual(policiesFor(spec, schemas).map((p) => p.name), ['wyrd_recepcion_notas_leer_propias']);
  // la cadena cliente_id → clientes.user_id: el rol también lee SU ficha en clientes (la subconsulta pasa por RLS)
  const chain = policiesFor({ ...RECEPCION, acciones: undefined, tablas: { reservas: ['leer_propias'] } }, schemas);
  assert.deepEqual(chain.map((p) => p.name), ['wyrd_recepcion_reservas_leer_propias', 'wyrd_recepcion_clientes_leer_propias']);
  assert.match(chain[1].sql, /has_role\(auth\.uid\(\), 'recepcion'\) and user_id = auth\.uid\(\)/);
  // si el rol ya lee clientes (leer_todas), no se repite
  const already = policiesFor({ ...RECEPCION, acciones: undefined, tablas: { reservas: ['leer_propias'], clientes: ['leer_todas'] } }, schemas).map((p) => p.name);
  assert.deepEqual(already, ['wyrd_recepcion_reservas_leer_propias', 'wyrd_recepcion_clientes_leer_todas']);
});

test('plantillas: un nombre fijo por nivel de lectura; _propias llevan la cadena; nunca DROP', () => {
  const ps = policiesFor(RECEPCION, schemas);
  assert.deepEqual(ps.map((p) => p.name), ['wyrd_recepcion_reservas_leer_todas', 'wyrd_recepcion_clientes_leer_todas']);
  assert.equal(policyName('recepcion', 'reservas', 'leer_todas'), 'wyrd_recepcion_reservas_leer_todas');
  assert.ok(ps.every((p) => !/\bdrop\b/i.test(p.sql)), 'nunca DROP (pediría la frase de borrado)');
  assert.ok(ps.every((p) => /alter policy/.test(p.sql) && /create policy/.test(p.sql)), 'alter si existe, create si no');
  assert.ok(ps.every((p) => /for select/.test(p.sql)), 'sólo lectura por política');
  const own = policiesFor({ ...RECEPCION, acciones: undefined, tablas: { reservas: ['leer_propias'] } }, schemas).map((p) => p.sql).join('\n');
  assert.match(own, /public\.has_role\(auth\.uid\(\), 'recepcion'\) and cliente_id in \(select id from public\.clientes where user_id = auth\.uid\(\)\)/);
  assert.deepEqual(policiesFor({ ...RECEPCION, acciones: undefined, tablas: { roles: ['leer_todas'] } }, schemas), []);
});

test('fase 2: escribir_* y borrar_* ya no existen como nivel (la escritura es por acciones)', () => {
  const codes = (spec) => validateRoleSpec(spec, { schemas }).errors.map((e) => e.code);
  for (const l of ['escribir_todas', 'escribir_propias', 'borrar_todas', 'borrar_propias']) {
    assert.deepEqual(codes({ ...RECEPCION, acciones: undefined, tablas: { reservas: [l] } }), ['bad_level'], l);
  }
});

const spec = (rol, tablas, acciones) => ({ rol, nombre: rol, tablas, acciones });
const names = (s) => actionsFor(s, schemas).map((a) => a.name);

test('acciones: se generan sólo las declaradas, con el nombre de rol que sea (nada depende del nombre)', () => {
  for (const rol of ['recepcion', 'sub_admin', 'contador', 'x1']) {
    const s = spec(rol, { reservas: ['leer_todas'] }, { reservas: [{ tipo: 'editar_campos', columnas: ['fecha'] }, { tipo: 'borrar' }] });
    assert.deepEqual(names(s), [`wyrd_${rol}_reservas_editar_campos`, `wyrd_${rol}_reservas_borrar`]);
  }
  const sql = actionsFor(spec('contador', { reservas: ['leer_todas'] }, { reservas: [{ tipo: 'borrar' }] }), schemas)[0].sql;
  assert.match(sql, /security definer set search_path = public/);
  assert.match(sql, /has_role\(auth\.uid\(\), 'contador'\)/);
  assert.match(sql, /revoke all on function public\.wyrd_contador_reservas_borrar\(uuid\) from public, anon/);
  assert.deepEqual(names(spec('r1', { reservas: ['leer_todas'] })), [], 'sin acciones declaradas no hay funciones');
});

test('acciones: se rechaza lo peligroso o mal armado', () => {
  const codes = (s) => validateRoleSpec(s, { schemas }).errors.map((e) => e.code);
  const R = { reservas: ['leer_todas'] };
  assert.deepEqual(codes(spec('r1', R, { pagos: [{ tipo: 'borrar' }] })), ['action_needs_read']);
  assert.deepEqual(codes(spec('r1', R, { user_roles: [{ tipo: 'borrar' }] })), ['forbidden_table']);
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'inventada' }] })), ['bad_action']);
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'borrar' }, { tipo: 'borrar' }] })), ['dup_action']);
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'editar_campos', columnas: ['no_existe'] }] })), ['bad_column']);
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'editar_campos', columnas: ['id'] }] })), ['bad_columns'], 'la llave se quita sola y queda sin columnas');
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'editar_campos', columnas: ['id', 'fecha'] }] })), [], 'id y created_at no son de una persona: se quitan sin error');
  assert.deepEqual(codes(spec('r1', { clientes: ['leer_todas'] }, { clientes: [{ tipo: 'editar_campos', columnas: ['user_id'] }] })), ['protected_column']);
  assert.deepEqual(codes(spec('r1', { clientes: ['leer_todas'] }, { clientes: [{ tipo: 'crear', columnas: ['user_id'] }] })), ['protected_column']);
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'editar_campos', columnas: [] }] })), ['bad_columns']);
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'cambiar_estado', columna: 'fecha', valores: [] }] })), ['bad_status_value']);
  const longTable = `reservas_${'x'.repeat(40)}`;
  const longSchemas = tableSchemas([['supabase/migrations/20261021000000_x.sql', `create table public.${longTable} (id uuid primary key, fecha date);`]]);
  assert.deepEqual(validateRoleSpec(spec('recepcion', { [longTable]: ['leer_todas'] }, { [longTable]: [{ tipo: 'editar_campos', columnas: ['fecha'] }] }), { schemas: longSchemas }).errors.map((e) => e.code), ['name_too_long']);
  assert.deepEqual(codes(spec('r1', R, { reservas: [{ tipo: 'borrar' }], '*': [{ tipo: 'cambiar_estado', columna: 'fecha', valores: ['a'] }] })), ['wildcard_action']);
  assert.deepEqual(actionsFor(spec('r1', R, { pagos: [{ tipo: 'borrar' }] }), schemas), [], 'inválida → ninguna función');
  // en alcance propio: crear sólo con dueño directo; la columna del dueño no se edita
  assert.deepEqual(codes(spec('r1', { reservas: ['leer_propias'] }, { reservas: [{ tipo: 'crear', columnas: ['fecha'] }] })), ['action_scope']);
  assert.deepEqual(codes(spec('r1', { reservas: ['leer_propias'] }, { reservas: [{ tipo: 'editar_campos', columnas: ['cliente_id'] }] })), ['protected_column']);
  assert.deepEqual(codes(spec('r1', { notas: ['leer_propias'] }, { notas: [{ tipo: 'crear', columnas: ['texto'] }] })), []);
});

test('comodín: "*" se expande a todas las tablas menos las vedadas, y lo explícito gana', () => {
  const s = spec('sub_admin', { '*': ['leer_todas'] }, { '*': [{ tipo: 'crear', columnas: '*' }, { tipo: 'editar_campos', columnas: '*' }, { tipo: 'borrar' }], pagos: [{ tipo: 'borrar' }] });
  const r = resolveSpec(s, schemas);
  assert.deepEqual(Object.keys(r.tablas).sort(), ['clientes', 'notas', 'pagos', 'reservas']);
  assert.deepEqual(r.acciones.pagos, [{ tipo: 'borrar' }], 'lo explícito gana');
  assert.deepEqual(r.acciones.clientes.find((a) => a.tipo === 'editar_campos').columnas, ['nombre'], 'sin la llave ni user_id');
  assert.deepEqual(r.acciones.clientes.find((a) => a.tipo === 'crear').columnas, ['id', 'nombre'], 'crear sin user_id');
  assert.equal(validateRoleSpec(s, { schemas }).ok, true);
  assert.equal(names(s).length, 3 * 3 + 1);
  // el comodín _propias se salta las tablas sin dueño en vez de preguntar por cada una
  const own = validateRoleSpec(spec('p', { '*': ['leer_propias'] }), { schemas });
  assert.deepEqual(own.ask, []);
  assert.deepEqual(Object.keys(resolveSpec(spec('p', { '*': ['leer_propias'] }), schemas).tablas).sort(), ['clientes', 'notas', 'reservas']);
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

test('id con valor por defecto y created_at no son de una persona: se quitan de crear/editar (comodín y lista explícita), sin error', () => {
  const sc = tableSchemas([['supabase/migrations/20261021000000_x.sql',
    'create table public.clases (id uuid primary key default gen_random_uuid(), nombre text, created_at timestamptz default now());']]);
  const crear = (columnas) => resolveSpec(spec('r1', { clases: ['leer_todas'] }, { clases: [{ tipo: 'crear', columnas }, { tipo: 'editar_campos', columnas }] }), sc).acciones.clases.map((a) => a.columnas);
  assert.deepEqual(crear('*'), [['nombre'], ['nombre']]);
  assert.deepEqual(crear(['id', 'nombre', 'created_at']), [['nombre'], ['nombre']]);
  assert.equal(validateRoleSpec(spec('r1', { clases: ['leer_todas'] }, { clases: [{ tipo: 'crear', columnas: ['id', 'nombre', 'created_at'] }] }), { schemas: sc }).ok, true);
  // una columna que no existe NO se quita en silencio: sigue siendo error
  assert.deepEqual(validateRoleSpec(spec('r1', { clases: ['leer_todas'] }, { clases: [{ tipo: 'crear', columnas: ['nombre', 'fantasma'] }] }), { schemas: sc }).errors.map((e) => e.code), ['bad_column']);
});
