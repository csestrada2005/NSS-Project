import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { schemaForPrompt, roleSystemPrompt, parseRoleAnswer, planRole, describeRole, explainRoleErrors } from '../src/utils/roleRequest.js';
import { newDb, applyModules, addUser, asUser, count } from './pgHarness.js';

// 2026-10-26 — roles fase 2: el flujo del chat. La IA sólo propone una especificación; Wyrd valida y escribe el SQL.
const APP = `
create table public.clientes (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), nombre text);
create table public.reservas (id uuid primary key default gen_random_uuid(), cliente_id uuid references public.clientes(id), fecha text, estado text default 'pendiente' check (estado in ('pendiente','confirmada','cancelada')));
create table public.pagos (id uuid primary key default gen_random_uuid(), monto numeric);
alter table public.clientes enable row level security;
alter table public.reservas enable row level security;
alter table public.pagos enable row level security;
`;
const MANIFEST = JSON.stringify({ version: 1, modules: { accounts: { version: '2.2.0', hash: 'x', sql: 'applied', mode: 'clientes' } } }, null, 2);
const FILES = [
  ['supabase/migrations/20261021000000_app.sql', APP],
  ['src/modules/manifest.json', MANIFEST],
  ['src/pages/Index.tsx', 'export default function Index() { return null; }'],
];
const schemas = tableSchemas(FILES);
// Un `t` de prueba que devuelve la clave y sus variables (el diccionario real se revisa abajo).
const t = (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);

test('el esquema que ve la IA muestra tablas, columnas, estados y dueños; nunca roles ni user_roles', () => {
  const text = schemaForPrompt(new Map([...schemas, ['roles', { cols: new Map([['id', {}]]) }], ['user_roles', { cols: new Map() }]]));
  assert.match(text, /^clientes: id\(pk\), user_id\(user\), nombre$/m);
  assert.match(text, /reservas: .*cliente_id\(→clientes\).*estado\(\[pendiente\|confirmada\|cancelada\]\)/);
  assert.ok(!/^roles:|^user_roles:/m.test(text));
  assert.ok(roleSystemPrompt(schemas).includes('reservas:'));
});

test('la respuesta de la IA: especificación, pregunta, otro tema o basura (con o sin cerca ```json)', () => {
  const spec = { rol: 'contador', nombre: 'Contador', tablas: { pagos: ['leer_todas'] } };
  assert.deepEqual(parseRoleAnswer(JSON.stringify({ spec })), { kind: 'spec', spec, uncovered: [] });
  assert.deepEqual(parseRoleAnswer('```json\n' + JSON.stringify({ spec: { ...spec, no_cubierto: ['por sucursal', 5, ''] } }) + '\n```'), { kind: 'spec', spec, uncovered: ['por sucursal'] });
  assert.deepEqual(parseRoleAnswer('{"pregunta": "¿Qué debe ver?"}'), { kind: 'ask', question: '¿Qué debe ver?' });
  assert.deepEqual(parseRoleAnswer('{"otro_tema": true}'), { kind: 'other' });
  for (const bad of ['', 'hola', '{"spec": 3}', '{"spec": []}', '{"pregunta": ""}', '[]', '{"modifiedFiles":[]}']) assert.deepEqual(parseRoleAnswer(bad), { kind: 'bad' }, bad);
});

test('planRole: arma la migración (rol, políticas, acciones) con sello posterior a todo; el nombre del rol da igual', () => {
  for (const [rol, nombre] of [['recepcion', 'Recepción'], ['sub_admin', 'Sub admin'], ['contador', "Contador d'oro"]]) {
    const plan = planRole({ rol, nombre, tablas: { reservas: ['leer_todas'], clientes: ['leer_todas'] }, acciones: { reservas: [{ tipo: 'cambiar_estado', columna: 'estado', valores: ['confirmada', 'cancelada'] }] } }, FILES, Date.UTC(2026, 9, 26));
    assert.equal(plan.ok, true, rol);
    assert.match(plan.path, new RegExp(`^supabase/migrations/\\d{14}_wyrd_roles_${rol}\\.sql$`));
    assert.ok(plan.path.split('/').pop().slice(0, 14) > '20261021000000');
    assert.deepEqual(plan.actions, [`wyrd_${rol}_reservas_cambiar_estado`]);
    assert.equal(plan.policies.length, 2);
    assert.match(plan.sql, /insert into public\.roles/);
    assert.ok(!/\bdrop\b/i.test(plan.sql));
  }
});

test('planRole rechaza lo peligroso y lo dice; un pedido _propias sin dueño devuelve la pregunta, no una columna inventada', () => {
  const R = { rol: 'x1', nombre: 'X', tablas: { reservas: ['leer_todas'] } };
  const bad = (spec) => { const p = planRole(spec, FILES); assert.equal(p.ok, false); return p; };
  assert.deepEqual(bad({ ...R, rol: 'admin' }).errors.map((e) => e.code), ['base_role']);
  assert.deepEqual(bad({ ...R, rol: 'cliente' }).errors.map((e) => e.code), ['base_role']);
  assert.deepEqual(bad({ ...R, tablas: { user_roles: ['leer_todas'] } }).errors.map((e) => e.code), ['forbidden_table']);
  assert.deepEqual(bad({ ...R, tablas: { fantasma: ['leer_todas'] } }).errors.map((e) => e.code), ['unknown_table']);
  assert.deepEqual(bad({ ...R, acciones: { reservas: [{ tipo: 'cambiar_estado', columna: 'estado', valores: ['gratis'] }] } }).errors.map((e) => e.code), ['bad_status_value']);
  assert.deepEqual(bad({ ...R, acciones: { reservas: [{ tipo: 'editar_campos', columnas: ['user_id'] }] } }).errors.map((e) => e.code), ['bad_column'], 'user_id no existe en reservas');
  assert.deepEqual(bad({ ...R, tablas: { clientes: ['leer_todas'] }, acciones: { clientes: [{ tipo: 'editar_campos', columnas: ['user_id'] }] } }).errors.map((e) => e.code), ['protected_column'], 'lo que lleva al usuario sí se rechaza');
  const own = bad({ ...R, tablas: { pagos: ['leer_propias'] } });
  assert.deepEqual([own.errors, own.ask], [[], [{ table: 'pagos', level: 'leer_propias' }]]);
  assert.equal(planRole(null, FILES).ok, false);
});

test('describeRole: resumen en palabras simples, sin lo que no se incluyó, con lo no cubierto y el paso de Aplicar', () => {
  const plan = planRole({ rol: 'recepcion', nombre: 'Recepción', tablas: { reservas: ['leer_todas'], clientes: ['leer_propias'] },
    acciones: { reservas: [{ tipo: 'cambiar_estado', columna: 'estado', valores: ['confirmada'] }, { tipo: 'editar_campos', columnas: ['fecha'] }, { tipo: 'borrar' }] } }, FILES);
  assert.equal(plan.ok, true);
  const text = describeRole(plan, ['por sucursal'], t);
  assert.match(text, /^roles\.summary\.head \{"name":"Recepción"\}/);
  assert.match(text, /• reservas: roles\.summary\.readAll; roles\.summary\.estado \{"col":"estado","vals":"confirmada"\}; roles\.summary\.editar \{"cols":"fecha"\}; roles\.summary\.borrar/);
  assert.match(text, /• clientes: roles\.summary\.readOwn/);
  assert.ok(!/pagos/.test(text));
  assert.match(text, /roles\.summary\.uncovered \{"items":"por sucursal"\}/);
  assert.match(text, /roles\.summary\.apply$/);
  assert.ok(!/roles\.summary\.uncovered/.test(describeRole(plan, [], t)));
});

test('los textos de roles existen en español e inglés y cubren todos los códigos de error del validador', () => {
  const es = readFileSync(new URL('../src/i18n/forge/es.ts', import.meta.url), 'utf8');
  const en = readFileSync(new URL('../src/i18n/forge/en.ts', import.meta.url), 'utf8');
  const codes = ['base_role', 'admin_is_fixed', 'bad_role_id', 'bad_name', 'bad_area', 'forbidden_table', 'unknown_table', 'action_needs_read', 'bad_action',
    'dup_action', 'bad_columns', 'bad_column', 'protected_column', 'no_pk', 'name_too_long', 'unsupported_type', 'bad_status_value', 'wildcard_action', 'action_scope', 'route_taken', 'no_accounts'];
  const keys = [...codes.map((c) => `roles.err.${c}`), 'roles.err.invalidSpec', 'roles.bad', 'roles.askOwner', 'roles.invalid',
    ...['head', 'readAll', 'readOwn', 'crear', 'editar', 'estado', 'borrar', 'never', 'uncovered', 'zone', 'apply'].map((k) => `roles.summary.${k}`),
    ...['question', 'action', 'short', 'waiting', 'done', 'none', 'taken'].map((k) => `roles.zone.${k}`)];
  for (const k of keys) for (const [name, dict] of [['es', es], ['en', en]]) assert.ok(dict.includes(`'${k}':`), `${name}: falta ${k}`);
  // un código desconocido cae en el texto genérico en lugar de mostrar la clave
  const real = (k) => (k === 'roles.err.invalidSpec' ? 'GENÉRICO' : k);
  assert.equal(explainRoleErrors([{ code: 'bad_level' }, { code: 'bad_spec' }], real), 'GENÉRICO');
});

test('de punta a punta con Postgres real: lo que Wyrd escribe para un rol corre dos veces sin error y deja al rol hacer sólo eso', async () => {
  const db = await newDb();
  await applyModules(db);
  await db.exec(APP);
  const plan = planRole({ rol: 'sub_admin', nombre: 'Sub admin', tablas: { '*': ['leer_todas'] },
    acciones: { '*': [{ tipo: 'editar_campos', columnas: '*' }], reservas: [{ tipo: 'cambiar_estado', columna: 'estado', valores: ['confirmada', 'cancelada'] }, { tipo: 'editar_campos', columnas: ['fecha'] }] } }, FILES);
  assert.equal(plan.ok, true);
  await db.exec(plan.sql);
  await db.exec(plan.sql);
  const sub = await addUser(db, 'sub@x.com', ['sub_admin']);
  const otro = await addUser(db, 'otro@x.com', []);
  const c = (await db.query("insert into public.clientes (nombre) values ('Ana') returning id")).rows[0].id;
  const r = (await db.query("insert into public.reservas (cliente_id, fecha) values ($1, 'a') returning id", [c])).rows[0].id;
  await asUser(db, sub, async () => {
    assert.equal(await count(db, 'public.pagos'), 0);
    assert.equal(await count(db, 'public.reservas'), 1, 'lee');
    await db.query('select public.wyrd_sub_admin_reservas_cambiar_estado($1, $2)', [r, 'confirmada']);
    await db.query('select public.wyrd_sub_admin_clientes_editar_campos($1, $2)', [c, '{"nombre":"Ana B"}']);
  });
  assert.equal((await db.query('select estado from public.reservas')).rows[0].estado, 'confirmada');
  assert.equal((await db.query('select nombre from public.clientes')).rows[0].nombre, 'Ana B');
  await asUser(db, otro, async () => {
    await assert.rejects(db.query('select public.wyrd_sub_admin_reservas_cambiar_estado($1, $2)', [r, 'cancelada']));
  });
  assert.equal((await db.query("select count(*)::int n from public.roles where id = 'sub_admin'")).rows[0].n, 1, 'el rol quedó registrado una vez');
});
