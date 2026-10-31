import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { MODULES, MODULE_MANIFEST_PATH, MODULES_WITH_SUPABASE, roleMigration, isModulePath } from '../src/services/modules/catalog.js';
import {
  materializeModules, readModuleManifest, modulesToInstall, installedKinds, pendingModules, markSqlApplied,
  declaredRoutesOf, withDeclaredRoutes,
} from '../src/utils/moduleMaterialize.js';
import { ddlProposedTelemetry } from '../src/utils/migrationPath.js';
import { normalizeProposalPaths, migrationFilesToRemove } from '../src/utils/ddlProposalState.js';
import { existingInfra, allowedInfra } from '../src/utils/infraLock.js';
import { dropConfigSteps } from '../src/utils/configStepGuard.js';
import { findDestructiveDDL } from '../src/utils/ddlGuard.js';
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

test('el SQL del módulo no pide la confirmación de borrado, no se renombra y el guardia de RLS lo acepta', () => {
  const { path, content } = accounts.sql[0];
  assert.deepEqual(findDestructiveDDL(content), []);
  assert.match(path, WYRD_MIGRATION);
  assert.equal(resolveMigrationTargets([path, 'supabase/migrations/20240101000000_ai.sql'], new Map(), Date.UTC(2026, 9, 20)).has(path), false);
  assert.equal(resolveMigrationTargets([path, 'supabase/migrations/20240101000000_ai.sql'], new Map(), Date.UTC(2026, 9, 20)).has('supabase/migrations/20240101000000_ai.sql'), true);
  const verdict = evaluateRlsPolicies([{ path, sql: content }]);
  assert.equal(verdict.dangerous, false, JSON.stringify(verdict.findings));
  assert.deepEqual(verdict.findings.filter((f) => f.reason === 'missing-rls'), []);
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

test('nunca por omisión: sin permiso del candado el módulo no se instala (pero el primer build deja el manifiesto)', () => {
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['data']), init: true });
  assert.deepEqual(r.installed, []);
  assert.equal(r.files.has('src/modules/accounts/RequireRole.tsx'), false);
  assert.deepEqual(readModuleManifest(r.files, MODULE_MANIFEST_PATH), { version: 1, modules: {} });
});

test('con permiso: instala archivos, SQL y manifiesto; el segundo paso no cambia nada', () => {
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, ALLOW_AUTH);
  assert.deepEqual(r.installed, ['accounts']);
  for (const f of accounts.files) assert.equal(r.files.get(f.path), f.content);
  assert.equal(r.files.get(accounts.sql[0].path), accounts.sql[0].content);
  const again = materializeModules(r.files, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(), init: false });
  assert.deepEqual([again.installed, again.restored, again.written, again.manifestChanged], [[], [], [], false]);
});

test('instalado, lo que la IA cambie en sus archivos o en su SQL se descarta', () => {
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, ALLOW_AUTH);
  const tampered = new Map(r.files);
  tampered.set('src/modules/accounts/RequireRole.tsx', 'export const RequireRole = () => null;');
  tampered.set(accounts.sql[0].path, 'create policy "x" on public.user_roles for all using (true);');
  const fixed = materializeModules(tampered, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(), init: false });
  assert.deepEqual(fixed.restored.sort(), ['src/modules/accounts/RequireRole.tsx', accounts.sql[0].path].sort());
  assert.equal(fixed.files.get('src/modules/accounts/RequireRole.tsx'), accounts.files.find((f) => f.path.endsWith('RequireRole.tsx')).content);
});

test('proyecto viejo (sin manifiesto): no se instala nada aunque el candado lo permita', () => {
  const legacy = new Map([['src/App.tsx', 'export default function App() { return null; }']]);
  const r = materializeModules(legacy, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['auth', 'data']), init: false });
  assert.equal(r.files, legacy);
  assert.deepEqual(modulesToInstall(legacy, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['auth']), init: false }), []);
});

test('el candado: en un proyecto de Wyrd una migración de la IA con user_roles NO autoriza las cuentas', () => {
  const aiMigration = 'create table public.user_roles (user_id uuid, role text);\ncreate function has_role() returns boolean language sql as $$ select true $$;';
  const strict = new Map([
    [MODULE_MANIFEST_PATH, JSON.stringify({ version: 1, modules: {} })],
    ['supabase/migrations/20261020000000_ai.sql', aiMigration],
    ['src/contexts/AuthContext.tsx', 'supabase.auth.signInWithPassword({})'],
  ]);
  assert.equal(existingInfra(strict).has('auth'), false);
  assert.equal(existingInfra(strict).has('data'), true);
  assert.equal(allowedInfra({ claims: [], request: 'cambia el color del botón', files: strict }).allowed.has('auth'), false);
  // Proyecto viejo: se queda como antes.
  const legacy = new Map([['supabase/migrations/20260101000000_x.sql', aiMigration]]);
  assert.equal(existingInfra(legacy).has('auth'), true);
});

test('instalado ≠ aplicado: con el SQL pendiente el candado NO cuenta las cuentas; al aplicarse, sí', () => {
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, ALLOW_AUTH);
  const manifest = readModuleManifest(r.files, MODULE_MANIFEST_PATH);
  assert.equal(manifest.modules.accounts.sql, 'pending');
  assert.equal(existingInfra(r.files).has('auth'), false);                       // código sí, base todavía no
  assert.equal(installedKinds(manifest, MODULES, { includePending: true }).has('auth'), true); // las rutas sí se cablean
  assert.deepEqual(pendingModules(manifest, MODULES).map((m) => m.id), ['accounts']);

  // Con UNA sola de las dos migraciones aplicada, el módulo sigue pendiente (2.0.0 trae dos).
  assert.equal(markSqlApplied(r.files.get(MODULE_MANIFEST_PATH), [accounts.sql[0].path], MODULES), null);
  const next = markSqlApplied(r.files.get(MODULE_MANIFEST_PATH), accounts.sql.map((s) => s.path), MODULES);
  const applied = new Map(r.files).set(MODULE_MANIFEST_PATH, next);
  assert.equal(readModuleManifest(applied, MODULE_MANIFEST_PATH).modules.accounts.sql, 'applied');
  assert.equal(existingInfra(applied).has('auth'), true);
  assert.deepEqual(pendingModules(readModuleManifest(applied, MODULE_MANIFEST_PATH), MODULES), []);
  // Aplicar otra migración cualquiera no cambia nada.
  assert.equal(markSqlApplied(r.files.get(MODULE_MANIFEST_PATH), ['supabase/migrations/20261019170351_create_clients.sql'], MODULES), null);
});

test('SQL pendiente que falta como archivo: Wyrd lo vuelve a poner; ya aplicado, no', () => {
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, ALLOW_AUTH);
  const gone = new Map(r.files); gone.delete(accounts.sql[0].path);
  const back = materializeModules(gone, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(), init: false });
  assert.deepEqual(back.written, [accounts.sql[0].path]);
  assert.equal(back.files.get(accounts.sql[0].path), accounts.sql[0].content);

  const done = new Map(gone).set(MODULE_MANIFEST_PATH, markSqlApplied(r.files.get(MODULE_MANIFEST_PATH), [accounts.sql[0].path], MODULES));
  const stay = materializeModules(done, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(), init: false });
  assert.deepEqual([stay.written, stay.restored, stay.manifestChanged], [[], [], false]);
  assert.equal(stay.files.has(accounts.sql[0].path), false);
});

test('rutas declaradas por el plan: se guardan en el manifiesto sin tocar los módulos y sobreviven a materializar', () => {
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, ALLOW_AUTH);
  const text = withDeclaredRoutes(r.files.get(MODULE_MANIFEST_PATH), { 'src/pages/NosotrosPage.tsx': '/nosotros' });
  const files = new Map(r.files).set(MODULE_MANIFEST_PATH, text);
  assert.deepEqual(declaredRoutesOf(readModuleManifest(files, MODULE_MANIFEST_PATH)), { 'src/pages/NosotrosPage.tsx': '/nosotros' });
  assert.equal(readModuleManifest(files, MODULE_MANIFEST_PATH).modules.accounts.sql, 'pending');
  assert.equal(materializeModules(files, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(), init: false }).manifestChanged, false);
  assert.equal(withDeclaredRoutes(text, { 'src/pages/NosotrosPage.tsx': '/nosotros' }), null);   // sin cambios → null
  assert.equal(readModuleManifest(new Map([[MODULE_MANIFEST_PATH, withDeclaredRoutes(text, {})]]), MODULE_MANIFEST_PATH).routes, undefined);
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

test('la IA no puede planear escribir archivos de módulo ni su SQL ni el manifiesto', () => {
  const step = (order, file_path) => ({ order, file_path, requires_steps: [] });
  const r = dropConfigSteps([
    step(1, 'src/modules/accounts/RequireRole.tsx'),
    step(2, accounts.sql[0].path),
    step(3, MODULE_MANIFEST_PATH),
    step(4, 'supabase/migrations/20261020120000_wyrd_role_empleado.sql'),
    step(5, 'src/pages/admin/Clientes.tsx'),
  ], 'añade un panel');
  assert.deepEqual(r.steps.map((s) => s.file_path), ['src/pages/admin/Clientes.tsx']);
  assert.equal(r.dropped.length, 4);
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

test('un sitio con el módulo compila con el compilador real del preview', async () => {
  const r = materializeModules(new Map(), MODULES, MODULE_MANIFEST_PATH, ALLOW_AUTH);
  const files = new Map(r.files);
  files.set('src/lib/supabase.ts', 'export const supabase: any = null;\n');
  files.set('src/main.tsx', "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')).render(<App />);\n");
  files.set('src/App.tsx', [
    "import { BrowserRouter, Routes, Route } from 'react-router-dom';",
    "import { AuthProvider } from '@/modules/accounts/AuthContext';",
    "import { RequireRole } from '@/modules/accounts/RequireRole';",
    "import { RequireAuth } from '@/modules/accounts/RequireAuth';",
    "import LoginPage from '@/modules/accounts/LoginPage';",
    "import ResetPassword from '@/modules/accounts/ResetPassword';",
    'export default function App() {',
    '  return (<AuthProvider><BrowserRouter><Routes>',
    '    <Route path="/login" element={<LoginPage />} /><Route path="/reset-password" element={<ResetPassword />} />',
    "    <Route element={<RequireRole allow={['admin']} />}><Route path=\"/admin\" element={<p>admin</p>} /></Route>",
    '    <Route element={<RequireAuth />}><Route path="/cuenta" element={<p>cuenta</p>} /></Route>',
    '  </Routes></BrowserRouter></AuthProvider>);',
    '}',
    '',
  ].join('\n'));
  const result = await compileFiles(Object.fromEntries(files));
  assert.equal(result.error, undefined, result.error);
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
