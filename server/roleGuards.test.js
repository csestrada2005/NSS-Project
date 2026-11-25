import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateUnknownRoles, fixUnknownRoles, unknownRoleWarnings, isWyrdMigration, evaluateClientTables, evaluateAdminTables,
} from '../src/utils/rlsPolicyGuard.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { evaluateDatabase, fetchSecurityReport } from './securityCheck.js';
import { MODULES } from '../src/services/modules/catalog.js';

// 2026-10-21 — roles genéricos, A5: guards.
const MODULE_SQL = MODULES.flatMap((m) => m.sql.map((s) => s.content));
const POL = (role) => `create policy "ver citas" on public.citas for select to authenticated using (public.has_role(auth.uid(), '${role}'));`;
const PATH = 'supabase/migrations/20261021000000_ia.sql';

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
