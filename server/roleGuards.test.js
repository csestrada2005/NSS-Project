import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateUnknownRoles, fixUnknownRoles, unknownRoleWarnings, isWyrdMigration, evaluateClientTables, evaluateAdminTables,
} from '../src/utils/rlsPolicyGuard.js';
import { knownRoles, policiesFor, roleRowSql } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { evaluateDatabase, fetchSecurityReport } from './securityCheck.js';
import { MODULES } from '../src/services/modules/catalog.js';

// 2026-10-21 — roles genéricos, A5: guards.
const MODULE_SQL = MODULES.flatMap((m) => m.sql.map((s) => s.content));
const KNOWN = knownRoles(MODULE_SQL);
const POL = (role) => `create policy "ver citas" on public.citas for select to authenticated using (public.has_role(auth.uid(), '${role}'));`;
const PATH = 'supabase/migrations/20261021000000_ia.sql';

test('el módulo siembra admin y cliente: son los roles que existen sin que nadie los inserte', () => {
  assert.deepEqual([...KNOWN].sort(), ['admin', 'cliente']);
});

test('una política que usa has_role con un rol que no existe → grave; se quita y se avisa', () => {
  const r = evaluateUnknownRoles([{ path: PATH, sql: `${POL('admin')}\n${POL('recepcion')}`.replace('ver citas', 'ver citas 2') }], KNOWN);
  assert.deepEqual(r.findings.map((f) => [f.table, f.role, f.reason]), [['citas', 'recepcion', 'unknown-role']]);
  const sql = `${POL('admin')}\ncreate policy "x" on public.citas for select to authenticated using (public.has_role(auth.uid(), 'recepcion'));`;
  const fixed = fixUnknownRoles(sql, evaluateUnknownRoles([{ path: PATH, sql }], KNOWN).findings);
  assert.match(fixed, /has_role\(auth\.uid\(\), 'admin'\)/);
  assert.ok(!/recepcion/.test(fixed));
  assert.match(unknownRoleWarnings(r.findings, 'es')[0], /"recepcion"/);
  assert.match(unknownRoleWarnings(r.findings, 'en')[0], /"recepcion"/);
  // admin y cliente, con o sin cast, son válidos
  assert.deepEqual(evaluateUnknownRoles([{ path: PATH, sql: `${POL('cliente')}\n${POL('admin').replace("'admin'", "'admin'::text")}` }], KNOWN).findings, []);
});

test('los roles que se insertan en `roles` (por Wyrd) existen para el resto de las migraciones', () => {
  const known = knownRoles([...MODULE_SQL, roleRowSql({ rol: 'recepcion', nombre: 'Recepción' })]);
  assert.deepEqual(evaluateUnknownRoles([{ path: PATH, sql: POL('recepcion') }], known).findings, []);
});

test('las migraciones _wyrd_ son de Wyrd: no se juzgan', () => {
  assert.equal(isWyrdMigration('supabase/migrations/20261021000000_wyrd_roles_recepcion.sql'), true);
  assert.equal(isWyrdMigration('supabase/migrations/20261021000000_crear_citas.sql'), false);
  assert.deepEqual(evaluateUnknownRoles([{ path: 'supabase/migrations/20261021000000_wyrd_roles_x.sql', sql: POL('inventado') }], KNOWN).findings, []);
});

test('las políticas que genera Wyrd (_wyrd_roles_) no las marcan los guards de las tablas del panel', () => {
  const app = `create table public.clientes (id uuid primary key, user_id uuid references auth.users(id), nombre text);
create table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id), fecha date);`;
  const schemas = tableSchemas([['supabase/migrations/20261021000000_app.sql', app]]);
  const spec = { rol: 'recepcion', nombre: 'Recepción', tablas: { reservas: ['leer_todas', 'escribir_todas'], clientes: ['leer_todas'] } };
  const sql = policiesFor(spec, schemas).map((p) => p.sql).join('\n');
  const files = new Map([
    ['src/pages/cliente/Mis.tsx', "await supabase.from('reservas').select('*'); await supabase.from('clientes').select('*');"],
    ['src/pages/admin/R.tsx', "await supabase.from('reservas').select('*');"],
  ]);
  const wyrd = [{ path: 'supabase/migrations/20261021000001_wyrd_roles_recepcion.sql', sql }];
  assert.deepEqual(evaluateClientTables([...wyrd, { path: 'supabase/migrations/20261021000000_app.sql', sql: app }], files, { hasRole: true }).findings, []);
  assert.deepEqual(evaluateAdminTables(wyrd, files, { hasRole: true }).findings, []);
  // la MISMA política escrita por la IA (otro nombre de archivo) sí es una fuga: cualquier recepcionista… no hay rol, y un select sin filtro por usuario
  const ia = [{ path: 'supabase/migrations/20261021000001_ia.sql', sql }];
  assert.ok(evaluateClientTables([...ia, { path: 'supabase/migrations/20261021000000_app.sql', sql: app }], files, { hasRole: true }).findings.length > 0);
});

test('base real: política con un rol que no está en la tabla roles → grave (sólo si se pudo leer la tabla)', () => {
  const policies = [
    { table: 'citas', name: 'ok', cmd: 'SELECT', roles: '{authenticated}', qual: "has_role(auth.uid(), 'admin'::text)", check: null },
    { table: 'citas', name: 'mal', cmd: 'SELECT', roles: '{authenticated}', qual: "has_role(auth.uid(), 'recepcion'::text)", check: null },
    { table: 'citas', name: 'nuevo', cmd: 'INSERT', roles: '{authenticated}', qual: null, check: "(has_role(auth.uid(), 'contador'::text) AND true)" },
  ];
  const report = { tables: [], columns: [], functions: [], policies };
  const bad = evaluateDatabase({ ...report, roleIds: ['admin', 'cliente', 'contador'] });
  assert.deepEqual(bad.map((f) => [f.severity, f.kind, f.table, f.policy, f.columns]), [['grave', 'unknown_role', 'citas', 'mal', ['recepcion']]]);
  // sin la lista de roles (proyecto sin tabla roles o no se pudo leer) no se juzga
  assert.deepEqual(evaluateDatabase(report).filter((f) => f.kind === 'unknown_role'), []);
});

test('fetchSecurityReport pide los ids de roles sólo si la tabla existe', async () => {
  const calls = [];
  const fetchImpl = (withRoles) => async (_url, init) => {
    const query = JSON.parse(init.body).query;
    calls.push(query.includes('select id from public.roles') ? 'roles' : 'report');
    const body = query.includes('select id from public.roles')
      ? [{ id: 'admin' }, { id: 'cliente' }]
      : [{ report: { tables: withRoles ? [{ name: 'roles', rls: true }] : [], policies: [], columns: [], functions: [] } }];
    return { ok: true, text: async () => JSON.stringify(body) };
  };
  const a = await fetchSecurityReport('ref', 'tok', fetchImpl(true));
  assert.deepEqual(a.roleIds, ['admin', 'cliente']);
  const b = await fetchSecurityReport('ref', 'tok', fetchImpl(false));
  assert.equal(b.roleIds, undefined);
  assert.deepEqual(calls, ['report', 'roles', 'report']);
});
