import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateClientTables, evaluateAdminTables, fixAdminTables, hasOwnRowsPolicy, clientTableWarnings, adminTableWarnings,
  liveTablesWithOwnRows, schemasOf,
} from '../src/utils/rlsPolicyGuard.js';

// 2026-10-21 — entrega 3 del cierre de B: tablas del panel de cliente = filas propias.
const SRC = (extra = {}) => new Map([
  ['src/pages/cliente/MisCitas.tsx', `await supabase.from('citas').select('*'); await supabase.from('documentos').select('*');`],
  ...Object.entries(extra),
]);
const SCHEMA = `create table public.clientes (id uuid primary key, user_id uuid references auth.users(id), nombre text);
create table public.citas (id uuid primary key, cliente_id uuid references public.clientes(id), user_id uuid references auth.users(id), nota text);
create table public.documentos (id uuid primary key, cliente_id uuid references public.clientes(id));
create table public.solo_admin (id uuid primary key);
`;
const PATH = 'supabase/migrations/20261021000000_x.sql';
// El esquema va en el MISMO lote que las políticas (como llega del orquestador).
const full = (body) => `${SCHEMA}${body}`;
const sql = (body) => [{ path: PATH, sql: full(body) }];
const OWN = `create policy "own citas" on public.citas for select to authenticated using (cliente_id in (select id from public.clientes where user_id = auth.uid()));`;
const OPEN = `create policy "citas select" on public.citas for select to authenticated using (true);`;
const kinds = (r) => r.findings.map((f) => `${f.reason}:${f.table}:${f.command}`);

test('(a) SELECT using (true) en una tabla que sólo lee el panel de cliente → grave; se quita y queda el admin', () => {
  const r = evaluateClientTables(sql(OPEN), SRC(), { hasRole: true });
  assert.deepEqual(kinds(r), ['client-table-open:citas:SELECT']);
  assert.equal(r.findings[0].needsOwnPolicy, true);
  const fixed = fixAdminTables(full(OPEN), r.findings);
  assert.ok(!/using \(true\)/.test(fixed));
  assert.match(fixed, /wyrd_admin_citas/);
  assert.match(fixed, /es del panel de cliente/); // el comentario dice el panel correcto
  assert.deepEqual(evaluateClientTables([{ path: PATH, sql: fixed }], SRC(), { hasRole: true }).findings, []); // idempotente
  assert.equal(fixAdminTables(fixed, r.findings), fixed);
});

test('el comentario de la política de admin sigue diciendo "panel de administración" en las tablas de admin', () => {
  const files = new Map([['src/pages/admin/Lista.tsx', "await supabase.from('solo_admin').select('*');"]]);
  const pol = `create policy "o" on public.solo_admin for select to authenticated using (true);`;
  const r = evaluateAdminTables([{ path: PATH, sql: full(pol) }], files, { hasRole: true });
  assert.match(fixAdminTables(full(pol), r.findings), /es del panel de administración/);
});

test('(b) política atada a auth.uid() (directa o por subconsulta) → no se toca', () => {
  assert.deepEqual(evaluateClientTables(sql(OWN), SRC(), { hasRole: true }).findings, []);
  const direct = `create policy "own" on public.citas for select to authenticated using (user_id = auth.uid());`;
  assert.deepEqual(evaluateClientTables(sql(direct), SRC(), { hasRole: true }).findings, []);
});

test('has_role(auth.uid(), \'cliente\') solo NO limita por fila: cualquier cliente pasaría → grave', () => {
  const byRole = `create policy "r" on public.citas for select to authenticated using (public.has_role(auth.uid(), 'cliente'));`;
  assert.deepEqual(kinds(evaluateClientTables(sql(byRole), SRC(), { hasRole: true })), ['client-table-open:citas:SELECT']);
  const both = `create policy "r" on public.citas for select to authenticated using (public.has_role(auth.uid(), 'cliente') and user_id = auth.uid());`;
  assert.deepEqual(evaluateClientTables(sql(both), SRC(), { hasRole: true }).findings, []);
});

test('(c) INSERT with check (true) de authenticated → grave; INSERT atado a auth.uid() no', () => {
  const ins = `create policy "i" on public.citas for insert to authenticated with check (true);`;
  assert.deepEqual(kinds(evaluateClientTables(sql(ins), SRC(), { hasRole: true })), ['client-table-open:citas:INSERT']);
  const own = `create policy "i" on public.citas for insert to authenticated with check (user_id = auth.uid());`;
  assert.deepEqual(evaluateClientTables(sql(own), SRC(), { hasRole: true }).findings, []);
});

test('(d) tabla que también lee una página pública → aviso, sin cambios', () => {
  const files = SRC({ 'src/pages/Servicios.tsx': `await supabase.from('citas').select('id');` });
  const r = evaluateClientTables(sql(OPEN), files, { hasRole: true });
  assert.deepEqual(kinds(r), ['client-table-shared:citas:SELECT']);
  assert.equal(r.findings[0].statement, null);
  assert.equal(fixAdminTables(full(OPEN), r.findings), full(OPEN));
});

test('(e) sin módulo de cuentas no se corrige solo: aviso', () => {
  const r = evaluateClientTables(sql(OPEN), SRC(), { hasRole: false });
  assert.equal(r.findings[0].fixable, false);
  assert.equal(fixAdminTables(full(OPEN), r.findings), full(OPEN));
  assert.match(clientTableWarnings(r.findings, 'es')[0], /No pude corregirla sola/);
});

test('(f) tabla de admin Y de cliente (no pública) se trata como de cliente; las que sólo lee admin/ no se juzgan aquí', () => {
  const files = new Map([
    ['src/pages/cliente/MisCitas.tsx', `await supabase.from('citas').select('*');`],
    ['src/pages/admin/Citas.tsx', `await supabase.from('citas').select('*'); await supabase.from('solo_admin').select('*');`],
  ]);
  const both = `${OPEN}\ncreate policy "sa" on public.solo_admin for select to authenticated using (true);`;
  assert.deepEqual(kinds(evaluateClientTables(sql(both), files, { hasRole: true })), ['client-table-open:citas:SELECT']);
});

test('admin-only y service_role no se tocan; ALL de admin no genera otra política', () => {
  const admin = `create policy "a" on public.citas for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create policy "s" on public.citas for select to service_role using (true);`;
  assert.deepEqual(evaluateClientTables(sql(admin), SRC(), { hasRole: true }).findings, []);
  const r = evaluateClientTables(sql(`${admin}\n${OPEN}`), SRC(), { hasRole: true });
  assert.equal(r.findings[0].addAdminPolicy, false);
});

test('(h) hasOwnRowsPolicy: filas propias sí; sólo admin, abierta o por rol, no', () => {
  const sc = schemasOf([], sql(''));
  assert.equal(hasOwnRowsPolicy(OWN, 'citas', sc), true);
  assert.equal(hasOwnRowsPolicy(OPEN, 'citas', sc), false);
  assert.equal(hasOwnRowsPolicy(`create policy "a" on public.citas for all to authenticated using (public.has_role(auth.uid(), 'admin'));`, 'citas', sc), false);
  assert.equal(hasOwnRowsPolicy(`create policy "r" on public.citas for select to authenticated using (public.has_role(auth.uid(), 'cliente'));`, 'citas', sc), false);
  assert.equal(hasOwnRowsPolicy(OWN, 'otra', sc), false);
  assert.equal(hasOwnRowsPolicy(`create policy "w" on public.citas for select to authenticated using (id = auth.uid());`, 'citas', sc), false); // columna equivocada
});

test('aviso cuando la reparación no dejó la política de filas propias', () => {
  const r = evaluateClientTables(sql(OPEN), SRC(), { hasRole: true });
  assert.deepEqual(clientTableWarnings(r.findings, 'es', []), []);
  assert.match(clientTableWarnings(r.findings, 'es', ['citas'])[0], /no mostrará estos datos/);
  assert.match(clientTableWarnings(r.findings, 'en', ['citas'])[0], /will not show this data/);
});

test('la instrucción de reparación pide filas propias con la forma correcta y prohíbe lo abierto', async () => {
  const { findingInstruction } = await import('../src/utils/securityFix.js');
  const text = findingInstruction({ kind: 'client_table_own', table: 'citas' });
  assert.match(text, /select id from public\.clientes where user_id = auth\.uid\(\)/);
  assert.match(text, /NEVER using \(true\)/);
});

// 2026-10-21 (ajustes de Samuel a la entrega 3)
test('auth.uid() contra la columna EQUIVOCADA es grave: el id de la fila, o una referencia a otra tabla', () => {
  for (const cond of ['id = auth.uid()', 'cliente_id = auth.uid()', 'auth.uid() = id']) {
    const pol = `create policy "x" on public.citas for select to authenticated using (${cond});`;
    const r = evaluateClientTables(sql(pol), SRC(), { hasRole: true });
    assert.deepEqual(kinds(r), ['client-table-open:citas:SELECT'], cond);
    assert.equal(r.findings[0].detail, 'owner-column');
  }
  // user_id referencia auth.users: bien, en cualquiera de las formas
  for (const cond of ['user_id = auth.uid()', 'auth.uid() = user_id', 'user_id = (select auth.uid())']) {
    const pol = `create policy "x" on public.citas for select to authenticated using (${cond});`;
    assert.deepEqual(evaluateClientTables(sql(pol), SRC(), { hasRole: true }).findings, [], cond);
  }
});

test('la cadena cliente_id → clientes.user_id → auth.users se lee del esquema; si el eslabón no apunta, grave', () => {
  assert.deepEqual(evaluateClientTables(sql(OWN), SRC(), { hasRole: true }).findings, []);
  // la subconsulta compara una columna de clientes que NO lleva al usuario (su propio id)
  const wrongInner = `create policy "x" on public.citas for select to authenticated using (cliente_id in (select id from public.clientes where id = auth.uid()));`;
  assert.deepEqual(kinds(evaluateClientTables(sql(wrongInner), SRC(), { hasRole: true })), ['client-table-open:citas:SELECT']);
  // cliente_id apunta a clientes, pero la subconsulta es de OTRA tabla: la cadena no cierra
  const wrongChain = `create policy "x" on public.documentos for select to authenticated using (cliente_id in (select id from public.citas where user_id = auth.uid()));`;
  assert.deepEqual(kinds(evaluateClientTables(sql(wrongChain), SRC(), { hasRole: true })), ['client-table-open:documentos:SELECT']);
});

test('columna que el esquema no conoce → aviso "no pude confirmar", nunca "bien"; la política no se toca', () => {
  const pol = `create policy "x" on public.citas for select to authenticated using (dueno = auth.uid());`;
  const r = evaluateClientTables(sql(pol), SRC(), { hasRole: true });
  assert.deepEqual(kinds(r), ['client-table-owner-unknown:citas:SELECT']);
  assert.equal(r.findings[0].statement, null);
  assert.match(clientTableWarnings(r.findings, 'es')[0], /no pude confirmar/);
  // sin la migración de la tabla en el proyecto tampoco se puede saber
  const noSchema = [{ path: 'supabase/migrations/20261021000000_y.sql', sql: OWN }];
  assert.deepEqual(kinds(evaluateClientTables(noSchema, SRC(), { hasRole: true })), ['client-table-owner-unknown:citas:SELECT']);
});

test('.from(variable) en el panel de cliente o de admin → "no verificable" con el archivo; nunca se da por bueno', () => {
  const files = new Map([
    ['src/pages/cliente/Lista.tsx', 'await supabase.from(tabla).select("*");'],
    ['src/pages/admin/Lista.tsx', 'await supabase!.from(cfg.table).select("*");'],
    ['src/pages/cliente/Ok.tsx', "await supabase.from('citas').select('*');"],
  ]);
  const c = evaluateClientTables(sql(''), files, { hasRole: true });
  assert.deepEqual(c.findings.map((f) => [f.reason, f.path]), [['client-table-unverifiable', 'src/pages/cliente/Lista.tsx']]);
  assert.match(clientTableWarnings(c.findings, 'es')[0], /src\/pages\/cliente\/Lista\.tsx/);
  const a = evaluateAdminTables([{ path: 'm.sql', sql: '' }], files, { hasRole: true });
  assert.deepEqual(a.findings.map((f) => [f.reason, f.path]), [['admin-table-unverifiable', 'src/pages/admin/Lista.tsx']]);
  assert.match(adminTableWarnings(a.findings, 'es')[0], /src\/pages\/admin\/Lista\.tsx/);
});

test('base real: tablas que YA tienen política de filas propias no piden reparación', () => {
  const live = liveTablesWithOwnRows([
    { table: 'citas', cmd: 'SELECT', roles: '{authenticated}', qual: '(user_id = auth.uid())' },
    { table: 'documentos', cmd: 'SELECT', roles: '{authenticated}', qual: 'true' },
    { table: 'pagos', cmd: 'ALL', roles: '{authenticated}', qual: "has_role(auth.uid(), 'admin'::app_role)" },
    { table: 'avisos', cmd: 'SELECT', roles: '{anon}', qual: '(user_id = auth.uid())' },
    { table: 'notas', cmd: 'INSERT', roles: '{authenticated}', qual: null },
  ]);
  assert.deepEqual([...live], ['citas']);
});

test('user_id sin llave a auth.users: la política vale (no es fuga), con un aviso leve de calidad de datos', () => {
  const schema = `create table public.notas (id uuid primary key, user_id uuid not null, texto text);\n`;
  const pol = `create policy "own" on public.notas for select to authenticated using (user_id = auth.uid());`;
  const files = new Map([['src/pages/cliente/Notas.tsx', "await supabase.from('notas').select('*');"]]);
  const r = evaluateClientTables([{ path: PATH, sql: schema + pol }], files, { hasRole: true });
  assert.deepEqual(r.findings.map((f) => [f.reason, f.detail, f.statement]), [['client-table-owner-no-fk', 'notas.user_id', null]]);
  assert.equal(r.findings[0].needsOwnPolicy, undefined); // no se cierra ni se repara nada
  assert.match(clientTableWarnings(r.findings, 'es')[0], /notas\.user_id no referencia a auth\.users/);
  assert.match(clientTableWarnings(r.findings, 'es')[0], /No es un problema de seguridad/);
  // con la llave, ni siquiera el aviso
  const withFk = schema.replace('user_id uuid not null', 'user_id uuid not null references auth.users(id)');
  assert.deepEqual(evaluateClientTables([{ path: PATH, sql: withFk + pol }], files, { hasRole: true }).findings, []);
});

test('Seguridad en la base real: las funciones de los módulos de Wyrd (todas) dan CERO hallazgos', async () => {
  const { MODULES } = await import('../src/services/modules/catalog.js');
  const { functionsInSql } = await import('../src/utils/publicFunctionGuard.js');
  const { evaluateDatabase } = await import('./securityCheck.js');
  const functions = MODULES.flatMap((m) => m.sql.flatMap((s) => functionsInSql(s.content)))
    .map((f) => ({ name: f.name, def: `CREATE OR REPLACE FUNCTION public.${f.name}()\n RETURNS boolean\n LANGUAGE sql\n SECURITY DEFINER\n SET search_path TO 'public'\nAS $function$${f.body}$function$\n` }));
  assert.ok(functions.length > 0, 'el módulo de cuentas trae funciones');
  assert.deepEqual(evaluateDatabase({ tables: [], policies: [], columns: [], functions }), []);
});

// 2026-10-21 — funciones que envuelven auth.uid(): cliente_de(auth.uid()) cuenta como filas propias sólo si es EXACTAMENTE el mapeo.
test('cliente_de(auth.uid()) con el cuerpo del mapeo → filas propias (la migración REAL de Pilates Brisa)', async () => {
  const { readFileSync } = await import('node:fs');
  const real = readFileSync(new URL('./fixtures/pilatesBrisaAiMigration.sql', import.meta.url), 'utf8');
  const files = new Map([['src/pages/cliente/MisReservas.tsx', "await supabase.from('reservas').select('*');"]]);
  const r = evaluateClientTables([{ path: PATH, sql: real }], files, { hasRole: true });
  assert.deepEqual(r.findings.filter((f) => f.reason === 'client-table-owner-unknown'), [], 'ya no hay el aviso falso');
  assert.deepEqual(r.findings.filter((f) => f.reason === 'client-table-open'), []);
});

test('cliente_de(auth.uid()): constante, null, otra columna, otro argumento, o sin la cadena → "no pude confirmar"', () => {
  const files = new Map([['src/pages/cliente/MisReservas.tsx', "await supabase.from('reservas').select('*');"]]);
  const base = (fnBody, params = '_user_id uuid') => `create table public.clientes (id uuid primary key, user_id uuid references auth.users(id), otro uuid);
create table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id));
create function public.cliente_de(${params}) returns uuid language sql stable security definer set search_path = public as $$ ${fnBody} $$;
create policy "own" on public.reservas for select to authenticated using (cliente_id = public.cliente_de(auth.uid()));`;
  const kindsOf = (sql) => evaluateClientTables([{ path: PATH, sql }], files, { hasRole: true }).findings.map((f) => f.reason);
  assert.deepEqual(kindsOf(base('select id from public.clientes where user_id = _user_id limit 1;')), []);
  assert.deepEqual(kindsOf(base('select id from public.clientes where user_id = _user_id')), []);
  for (const bad of [
    'select (select id from public.clientes limit 1);',                         // devuelve cualquier cliente
    'select null::uuid;',                                                         // null
    "select '00000000-0000-0000-0000-000000000000'::uuid;",                     // constante
    'select id from public.clientes where otro = _user_id limit 1;',            // filtra por otra columna
    'select id from public.clientes limit 1;',                                   // no filtra
    'select user_id from public.clientes where user_id = _user_id limit 1;',    // devuelve la columna dueña, no el id de la fila
  ]) assert.deepEqual(kindsOf(base(bad)), ['client-table-owner-unknown'], bad);
  assert.deepEqual(kindsOf(base('select id from public.clientes where user_id = _otro limit 1;', '_user_id uuid, _otro uuid')), ['client-table-owner-unknown'], 'filtra por otro argumento');
  // tabla sin la cadena hacia auth.users
  const noChain = base('select id from public.clientes where user_id = _user_id limit 1;').replace('user_id uuid references auth.users(id), ', 'user_id uuid, ');
  assert.deepEqual(kindsOf(noChain), ['client-table-owner-unknown']);
  // una función que no existe en el proyecto
  assert.deepEqual(kindsOf(base('select 1;').replace('create function public.cliente_de', 'create function public.otra')), ['client-table-owner-unknown']);
});

test('si cliente_de se REDEFINE en una migración posterior, se vuelve a revisar con la última definición', () => {
  const files = new Map([['src/pages/cliente/MisReservas.tsx', "await supabase.from('reservas').select('*');"]]);
  const first = `create table public.clientes (id uuid primary key, user_id uuid references auth.users(id));
create table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id));
create function public.cliente_de(_user_id uuid) returns uuid language sql stable as $$ select id from public.clientes where user_id = _user_id limit 1 $$;
create policy "own" on public.reservas for select to authenticated using (cliente_id = public.cliente_de(auth.uid()));`;
  const second = "create or replace function public.cliente_de(_user_id uuid) returns uuid language sql stable as $$ select id from public.clientes limit 1 $$;";
  const batch = [{ path: 'supabase/migrations/20261021000010_a.sql', sql: first }, { path: 'supabase/migrations/20261021000020_b.sql', sql: second }];
  const reasons = evaluateClientTables(batch, files, { hasRole: true }).findings.map((f) => f.reason);
  assert.deepEqual(reasons, ['client-table-owner-unknown']);
  assert.deepEqual(evaluateClientTables([batch[0]], files, { hasRole: true }).findings, []);
});
