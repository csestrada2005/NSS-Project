import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fichaTablesFrom, defaultFichas, buildFichaRow, readRolesState, validateNewUser,
  createProjectUser, setUserRole, deleteProjectUser,
} from './projectRoles.js';

// Pestaña "Roles" (2026-10-14). Forma real de Fisio Norte 9ff6c2da: user_roles
// con enum app_role (admin, patient); clientes(user_id unique → auth.users) es
// la ficha del paciente; citas no apunta a auth.users.
const col = (table_name, column_name, extra = {}) => ({
  table_name, link_column: 'user_id', one_per_user: true, column_name, data_type: 'text',
  is_nullable: 'YES', column_default: null, is_identity: 'NO', is_generated: 'NEVER', ...extra,
});
const LINKED = [
  col('clientes', 'id', { data_type: 'bigint', is_nullable: 'NO', is_identity: 'YES' }),
  col('clientes', 'user_id', { data_type: 'uuid' }),
  col('clientes', 'nombre', { is_nullable: 'NO' }),
  col('clientes', 'email', { is_nullable: 'NO' }),
  col('clientes', 'telefono'),
  col('clientes', 'created_at', { is_nullable: 'NO', column_default: 'now()' }),
  // Varias filas por usuario: no es ficha.
  { ...col('appointments', 'id'), link_column: 'patient_id', one_per_user: false },
];

test('fichas: clientes sí (una por usuario), appointments no; nombre y correo se rellenan solos', () => {
  const fichas = fichaTablesFrom(LINKED);
  assert.deepEqual(fichas.map((f) => f.table), ['clientes']);
  assert.deepEqual(fichas[0].ask, []);
  assert.deepEqual(defaultFichas(fichas, 'patient'), ['clientes']);
  assert.deepEqual(defaultFichas(fichas, 'admin'), []);
  const row = buildFichaRow(fichas[0], { userId: 'u1', email: 'ana@x.com', name: 'Ana', phone: '' });
  assert.deepEqual(row, { user_id: 'u1', nombre: 'Ana', email: 'ana@x.com' });
});

test('un obligatorio que Wyrd no sabe rellenar se pregunta', () => {
  const fichas = fichaTablesFrom([...LINKED, col('clientes', 'curp', { is_nullable: 'NO' })]);
  assert.deepEqual(fichas[0].ask, [{ name: 'curp', type: 'text' }]);
});

const fakeRun = (map) => async (sql) => {
  for (const [key, rows] of map) if (sql.includes(key)) return { ok: true, rows };
  return { ok: true, rows: [] };
};
const READY_RUN = fakeRun([
  ['pg_enum', [{ type_name: 'app_role', labels: ['admin', 'patient'] }]],
  ['from auth.users', [{ id: 'u0', email: 'dueno@x.com', created_at: 't', roles: ['admin'] }]],
  ['with linked', LINKED],
]);

test('estado: roles del enum, usuarios con sus roles y fichas; sin user_roles → no-roles', async () => {
  const state = await readRolesState(READY_RUN);
  assert.equal(state.status, 'ready');
  assert.deepEqual(state.roles, ['admin', 'patient']);
  assert.deepEqual(state.users[0], { id: 'u0', email: 'dueno@x.com', createdAt: 't', roles: ['admin'] });
  assert.equal((await readRolesState(fakeRun([]))).status, 'no-roles');
});

test('validación: rol inexistente, correo, contraseña corta, campo obligatorio', async () => {
  const state = await readRolesState(READY_RUN);
  const ok = { email: 'ana@x.com', password: '12345678', role: 'patient', fichas: ['clientes'], name: 'Ana' };
  assert.equal(validateNewUser(state, ok), null);
  assert.equal(validateNewUser(state, { ...ok, role: 'recepcionista' }), 'bad_role');
  assert.equal(validateNewUser(state, { ...ok, email: 'ana' }), 'bad_email');
  assert.equal(validateNewUser(state, { ...ok, password: '123' }), 'short_password');
  assert.equal(validateNewUser(state, { ...ok, fichas: ['citas'] }), 'bad_ficha');
  // clientes.nombre es obligatorio: sin nombre, error claro antes de crear nada.
  assert.equal(validateNewUser(state, { ...ok, name: ' ' }), 'missing_field');
  assert.equal(validateNewUser(state, { ...ok, role: 'admin', fichas: [], name: '' }), null);
});

/** Cliente falso de supabase-js: registra lo que se hizo y puede fallar a propósito. */
function fakeClient({ failTable, orphans = [] } = {}) {
  const log = [];
  const table = (name) => ({
    // fichas sin cuenta que ya existen (select … is(user_id, null) ilike(correo))
    select: () => ({ is: () => ({ ilike: async () => ({ data: orphans, error: null }) }) }),
    update: (patch) => ({
      eq: (c, v) => {
        log.push(['update', name, patch, { [c]: v }]);
        const res = Promise.resolve({ error: null });
        return Object.assign(res, { is: async () => ({ error: null }) });
      },
    }),
    insert: async (row) => { log.push(['insert', name, row]); return { error: name === failTable ? { message: 'boom' } : null }; },
    delete: () => ({
      eq: (c1, v1) => {
        const done = { error: null, then: (r) => (log.push(['delete', name, { [c1]: v1 }]), r({ error: null })) };
        return Object.assign(done, { eq: (c2, v2) => (log.push(['delete', name, { [c1]: v1, [c2]: v2 }]), Promise.resolve({ error: null })) });
      },
    }),
  });
  return {
    log,
    from: table,
    auth: {
      admin: {
        createUser: async ({ email }) => { log.push(['createUser', email]); return { data: { user: { id: 'new1' } }, error: null }; },
        deleteUser: async (id) => { log.push(['deleteUser', id]); return { error: null }; },
        getUserById: async () => ({ data: { user: { email: 'ana@x.com' } }, error: null }),
      },
    },
  };
}

test('alta: cuenta + rol + ficha clientes con user_id', async () => {
  const state = await readRolesState(READY_RUN);
  const client = fakeClient();
  const r = await createProjectUser(client, state, { email: 'Ana@X.com', password: '12345678', role: 'patient', fichas: ['clientes'], name: 'Ana' });
  assert.deepEqual(r, { ok: true, userId: 'new1' });
  assert.deepEqual(client.log, [
    ['createUser', 'ana@x.com'],
    ['insert', 'user_roles', { user_id: 'new1', role: 'patient' }],
    ['insert', 'clientes', { user_id: 'new1', nombre: 'Ana', email: 'ana@x.com' }],
  ]);
});

test('alta: si la ficha falla, se deshace todo (sin cuentas a medias)', async () => {
  const state = await readRolesState(READY_RUN);
  const client = fakeClient({ failTable: 'clientes' });
  const r = await createProjectUser(client, state, { email: 'ana@x.com', password: '12345678', role: 'patient', fichas: ['clientes'], name: 'Ana' });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ficha_failed');
  assert.deepEqual(client.log.at(-1), ['deleteUser', 'new1']);
});

test('cambiar rol sólo a roles que existen; borrar exige el correo exacto', async () => {
  const state = await readRolesState(READY_RUN);
  const client = fakeClient();
  assert.deepEqual(await setUserRole(client, state, { userId: 'u0', role: 'patient', assign: true }), { ok: true });
  assert.equal((await setUserRole(client, state, { userId: 'u0', role: 'recepcionista', assign: true })).error, 'bad_role');
  assert.equal((await deleteProjectUser(client, { userId: 'u1', confirmEmail: 'otra@x.com' })).error, 'confirm_mismatch');
  assert.deepEqual(await deleteProjectUser(client, { userId: 'u1', confirmEmail: ' ANA@x.com ' }), { ok: true });
});

// 2026-10-21 — módulo de cuentas 2.0: los roles son filas de public.roles (ya no el enum).
test('estado con la tabla roles: ids y nombres, admin y cliente primero; sin tabla usa el enum de antes', async () => {
  const run = fakeRun([
    ['to_regclass', [{ has_table: true }]],
    ['from public.roles', [{ id: 'admin', nombre: 'Administrador' }, { id: 'cliente', nombre: 'Cliente' }, { id: 'recepcion', nombre: 'Recepción' }]],
    ['from auth.users', [{ id: 'u0', email: 'dueno@x.com', created_at: 't', roles: ['admin'] }]],
    ['with linked', LINKED],
  ]);
  const state = await readRolesState(run);
  assert.equal(state.status, 'ready');
  assert.deepEqual(state.roles, ['admin', 'cliente', 'recepcion']);
  assert.deepEqual(state.roleNames, { admin: 'Administrador', cliente: 'Cliente', recepcion: 'Recepción' });
  // sin tabla: el enum de los proyectos con el módulo 1.0
  const legacy = await readRolesState(READY_RUN);
  assert.deepEqual(legacy.roles, ['admin', 'patient']);
  assert.deepEqual(legacy.roleNames, {});
  // la tabla existe pero vacía → no hay cuentas utilizables
  const empty = await readRolesState(fakeRun([['to_regclass', [{ has_table: true }]]]));
  assert.equal(empty.status, 'no-roles');
  // un rol que no está en la tabla no se puede asignar
  assert.equal(validateNewUser(state, { email: 'a@x.com', password: '12345678', role: 'inventado', fichas: [], name: 'A' }), 'bad_role');
});

// 2026-10-22 (5.º intento del check) — la ficha que el formulario público creó por correo se ENLAZA a la cuenta, no se duplica.
const NO_UNIQUE = LINKED.map((r) => ({ ...r, one_per_user: false, pk_column: 'id' }));

test('fichas: clientes SIN llave única en user_id sigue siendo ficha porque tiene correo; appointments (sin correo) no', () => {
  const fichas = fichaTablesFrom(NO_UNIQUE);
  assert.deepEqual(fichas.map((f) => f.table), ['clientes']);
  assert.equal(fichas[0].emailColumn, 'email');
  assert.equal(fichas[0].pk, 'id');
});

test('alta con una ficha sin cuenta del mismo correo: se enlaza (no se inserta otra) y los espacios/mayúsculas no importan', async () => {
  const state = await readRolesState(fakeRun([
    ['to_regclass', [{ has_table: true }]],
    ['from public.roles', [{ id: 'admin', nombre: 'Administrador' }, { id: 'cliente', nombre: 'Cliente' }]],
    ['from auth.users', []],
    ['with linked', NO_UNIQUE],
  ]));
  const client = fakeClient({ orphans: [{ id: 7, email: ' ANA@x.com ' }] });
  const r = await createProjectUser(client, state, { email: 'Ana@X.com', password: '12345678', role: 'cliente', fichas: ['clientes'], name: 'Ana' });
  assert.deepEqual(r, { ok: true, userId: 'new1' });
  assert.deepEqual(client.log.filter(([k]) => k === 'insert').map(([, t]) => t), ['user_roles'], 'no se creó otra ficha');
  assert.deepEqual(client.log.find(([k, t]) => k === 'update' && t === 'clientes'), ['update', 'clientes', { user_id: 'new1' }, { id: 7 }]);
  // dos fichas sin cuenta con ese correo: no se adivina, se crea la nueva (las viejas quedan para «Vincular»)
  const two = fakeClient({ orphans: [{ id: 7, email: 'ana@x.com' }, { id: 8, email: 'ana@x.com' }] });
  await createProjectUser(two, state, { email: 'ana@x.com', password: '12345678', role: 'cliente', fichas: ['clientes'], name: 'Ana' });
  assert.equal(two.log.filter(([k, t]) => k === 'insert' && t === 'clientes').length, 1);
  // otro correo con el mismo prefijo no se toma
  const other = fakeClient({ orphans: [{ id: 9, email: 'ana@x.com.mx' }] });
  await createProjectUser(other, state, { email: 'ana@x.com', password: '12345678', role: 'cliente', fichas: ['clientes'], name: 'Ana' });
  assert.equal(other.log.filter(([k, t]) => k === 'update' && t === 'clientes').length, 0);
});
