import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { MODULES, MODULE_MANIFEST_PATH, MODULES_WITH_SUPABASE, roleMigration, isModulePath } from '../src/services/modules/catalog.js';
import { ddlProposedTelemetry } from '../src/utils/migrationPath.js';
import { normalizeProposalPaths, migrationFilesToRemove } from '../src/utils/ddlProposalState.js';
import { evaluateRlsPolicies } from '../src/utils/rlsPolicyGuard.js';
import { WYRD_MIGRATION, resolveMigrationTargets } from '../src/utils/migrationPath.js';
import { compileFiles } from './compiler.js';

const accounts = MODULES.find((m) => m.id === 'accounts');
const ALLOW_AUTH = { allowed: new Set(['auth', 'data']), init: true };

test('módulos de infraestructura: sólo importan lo permitido; nunca createClient, llaves ni entorno', () => {
  for (const m of MODULES) {
    for (const f of m.files) {
      assert.doesNotMatch(f.content, /createClient|import\.meta\.env|process\.env|dangerouslySetInnerHTML|<script|eval\(|new Function/, f.path);
      for (const spec of f.content.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        const s = spec[1];
        const ok = ['react', 'react-router-dom', '@/lib/supabase'].includes(s) || s.startsWith('./') || s === '../manifest.json';
        assert.ok(ok, `${f.path} importa ${s}`);
        if (s === '@/lib/supabase') assert.ok(MODULES_WITH_SUPABASE.includes(m.id), `${m.id} no está en la lista de módulos con base`);
      }
      assert.match(f.path, new RegExp(`^src/modules/${m.id}/`));
    }
  }
});

test('el SQL de cuentas es idempotente y cumple el contrato de la pestaña Roles', () => {
  const sql = accounts.sql[0].content;
  assert.match(sql, /duplicate_object/);                                  // enum: se puede aplicar dos veces
  assert.match(sql, /create type public\.app_role as enum \('admin', 'cliente'\)/);
  assert.match(sql, /create table if not exists public\.user_roles/);
  assert.match(sql, /unique \(user_id, role\)/);                           // setUserRole ignora 23505
  assert.match(sql, /role public\.app_role not null/);                     // ROLE_TYPE_QUERY lee este enum
  assert.match(sql, /create or replace function public\.has_role\(_user_id uuid, _role public\.app_role\)/);
  assert.match(sql, /security definer\s+set search_path = public/);
  // Ninguna política deja escribir user_roles desde el navegador.
  const policies = [...sql.matchAll(/create policy[\s\S]*?;/g)].map((m) => m[0]);
  assert.equal(policies.length, 1);
  assert.match(policies[0], /for select to authenticated using \(user_id = auth\.uid\(\)\)/);
  assert.match(sql, /not exists \(\s*select 1 from pg_policies/);          // idempotente SIN drop
  assert.doesNotMatch(sql, /for (insert|update|delete|all)/i);
  assert.doesNotMatch(sql, /profiles/i);                                   // los roles nunca van en el perfil
});

test('rol nuevo: migración de Wyrd con nombre validado', () => {
  const m = roleMigration('empleado', '20261020120000');
  assert.equal(m.path, 'supabase/migrations/20261020120000_wyrd_role_empleado.sql');
  assert.match(m.content, /alter type public\.app_role add value if not exists 'empleado';/);
  assert.equal(roleMigration("x'; drop table user_roles; --", '20261020120000'), null);
  assert.equal(roleMigration('Empleado', '20261020120000'), null);
  assert.equal(roleMigration('empleado', 'ayer'), null);
  assert.ok(isModulePath(m.path));
});

test('check de B: la propuesta se ordena por nombre, así la migración del módulo va ANTES que la de la IA', () => {
  const ai = 'supabase/migrations/20261019170351_create_clients.sql';
  const mark = ddlProposedTelemetry([ai, accounts.sql[0].path]);        // orden de escritura: primero la de la IA
  assert.equal(mark, ` [DDL_PROPOSED:${accounts.sql[0].path},${ai}]`);
  assert.deepEqual(normalizeProposalPaths(mark.match(/DDL_PROPOSED:(.*)\]/)[1].split(',')), [accounts.sql[0].path, ai]);
});

test('check de B: un fallo no borra lo que no falló, y NUNCA el SQL de un módulo', () => {
  const ai = 'supabase/migrations/20261019170351_create_clients.sql';
  const later = 'supabase/migrations/20261019170352_create_citas.sql';
  const mod = accounts.sql[0].path;
  const failedAi = { outcome: 'failed', paths: [mod, ai, later], appliedPaths: [mod], reason: 'error: syntax error' };
  assert.deepEqual(migrationFilesToRemove(failedAi), [ai]);                                  // sólo la que falló; la siguiente queda pendiente
  // Aunque falle la del propio módulo: el SQL del módulo no sale.
  assert.deepEqual(migrationFilesToRemove({ outcome: 'failed', paths: [mod, ai], appliedPaths: [], reason: 'error: x' }), []);
  assert.deepEqual(migrationFilesToRemove({ outcome: 'dismissed', paths: [mod, ai] }), [ai]);
});

// safeNext: se prueba el TypeScript real del módulo, transpilado.
const safeNextSrc = accounts.files.find((f) => f.path.endsWith('safeNext.ts')).content;
const { safeNext } = await import('data:text/javascript;base64,' +
  Buffer.from(esbuild.transformSync(safeNextSrc, { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('safeNext: sólo rutas internas', () => {
  assert.equal(safeNext('/admin/clientes'), '/admin/clientes');
  assert.equal(safeNext('/admin?x=1#a'), '/admin?x=1#a');
  assert.equal(safeNext('/'), '/');
  for (const bad of [
    '//sitio-ajeno.com', '/\\sitio-ajeno.com', 'https://sitio-ajeno.com', 'http://x.com', 'javascript:alert(1)',
    '/\t/sitio-ajeno.com', '/\n/sitio-ajeno.com', '/\r/x.com', '\\\\x.com', 'admin', '', ' /admin', null, undefined, 42,
    '/' + 'a'.repeat(2001),
  ]) assert.equal(safeNext(bad), '/', JSON.stringify(bad));
});

test('crear cuenta (2.1.0): sólo en modalidad «clientes», con redirección interna, sin revelar si el correo existe', () => {
  const form = accounts.files.find((f) => f.path.endsWith('LoginForm.tsx')).content;
  const ctx = accounts.files.find((f) => f.path.endsWith('AuthContext.tsx')).content;
  assert.match(form, /mode === 'clientes'/);
  assert.match(form, /CAN_SIGN_UP && mode !== 'signup'/);
  assert.match(ctx, /emailRedirectTo: window\.location\.origin \+ '\/login'/);
  assert.doesNotMatch(form, /already registered|ya existe/i);
  assert.equal(accounts.version, '2.2.0');
  assert.deepEqual(accounts.sql.map((s) => s.since), ['1.0.0', '2.0.0', '2.1.0']);
});

test('Z9/X7: las páginas de cuentas dejan el espacio del header cuando es fijo', () => {
  const file = (n) => accounts.files.find((f) => f.path.endsWith(n)).content;
  assert.match(file('headerOffset.ts'), /position === 'fixed'/);
  for (const n of ['LoginForm.tsx', 'ResetPassword.tsx']) {
    assert.match(file(n), /useHeaderOffset\(\)/);
    assert.doesNotMatch(file(n), /px-4 py-10">/); // todo contenedor lleva el margen del header
  }
});
