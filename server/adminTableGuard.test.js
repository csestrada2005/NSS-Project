import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAdminTables, fixAdminTables, adminTableWarnings } from '../src/utils/rlsPolicyGuard.js';

// 2026-10-21 — tablas que sólo usa el panel de admin: sólo el admin lee y escribe.

const SQL = `
create table public.clients (id uuid primary key, name text not null);
alter table public.clients enable row level security;

create policy "anyone signed in reads clients"
  on public.clients for select to authenticated using (true);

create policy "anyone signed in adds clients"
  on public.clients for insert to authenticated with check (true);

create policy "form inserts"
  on public.clients for insert to anon with check (true);
`;
const mig = (sql = SQL) => [{ path: 'supabase/migrations/20260101000000_clients.sql', sql }];
const src = (extra = {}) => new Map(Object.entries({
  'src/pages/admin/ClientList.tsx': "supabase.from('clients').select('*')",
  ...extra,
}));

test('tabla sólo del panel: SELECT e INSERT de authenticated se cambian por sólo-admin', () => {
  const { findings } = evaluateAdminTables(mig(), src(), { hasRole: true });
  assert.deepEqual(findings.map((f) => f.command).sort(), ['INSERT', 'SELECT']);
  assert.ok(findings.every((f) => f.reason === 'admin-table-open' && f.fixable));
  const out = fixAdminTables(SQL, findings);
  assert.doesNotMatch(out, /reads clients|adds clients/);
  assert.match(out, /create policy "wyrd_admin_clients" on public\.clients for all to authenticated/);
  assert.match(out, /has_role\(auth\.uid\(\), 'admin'\)/);
  assert.doesNotMatch(out, /\bdrop\b/i);
});

test('el INSERT de anon (formulario público) no se toca', () => {
  const { findings } = evaluateAdminTables(mig(), src(), { hasRole: true });
  assert.ok(!findings.some((f) => f.policy === 'form inserts'));
  assert.match(fixAdminTables(SQL, findings), /form inserts/);
});

test('es idempotente', () => {
  const { findings } = evaluateAdminTables(mig(), src(), { hasRole: true });
  const once = fixAdminTables(SQL, findings);
  assert.equal(fixAdminTables(once, findings), once);
  assert.equal(evaluateAdminTables(mig(once), src(), { hasRole: true }).findings.length, 0);
});

test('tabla compartida con una página pública: sólo aviso, el SQL no cambia', () => {
  const files = src({ 'src/pages/Servicios.tsx': "supabase.from('clients').select('name')" });
  const { findings } = evaluateAdminTables(mig(), files, { hasRole: true });
  assert.deepEqual(findings.map((f) => f.reason), ['admin-table-shared']);
  assert.equal(fixAdminTables(SQL, findings), SQL);
  assert.match(adminTableWarnings(findings, 'es')[0], /la leen el panel y otra página/);
});

test('tabla compartida con política por filas propias: sin aviso', () => {
  const sql = `create policy "own rows" on public.clients for select to authenticated using (auth.uid() = user_id);`;
  const files = src({ 'src/pages/cliente/Mine.tsx': "supabase.from('clients').select('*')" });
  assert.equal(evaluateAdminTables(mig(sql), files, { hasRole: true }).findings.length, 0);
});

test('sin módulo de cuentas no se cambia nada, sólo se avisa', () => {
  const { findings } = evaluateAdminTables(mig(), src(), { hasRole: false });
  assert.ok(findings.length > 0 && findings.every((f) => !f.fixable));
  assert.equal(fixAdminTables(SQL, findings), SQL);
  assert.match(adminTableWarnings(findings, 'es')[0], /No pude corregirla sola/);
});

test('política sólo-admin existente: sin hallazgos y sin política extra', () => {
  const sql = `create policy "admin all" on public.clients for all to authenticated
    using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));`;
  assert.equal(evaluateAdminTables(mig(sql), src(), { hasRole: true }).findings.length, 0);
});

test('ya hay admin ALL: se quitan las abiertas pero no se duplica la del admin', () => {
  const sql = `${SQL}
create policy "admin all" on public.clients for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));`;
  const { findings } = evaluateAdminTables(mig(sql), src(), { hasRole: true });
  assert.ok(findings.every((f) => f.addAdminPolicy === false));
  assert.doesNotMatch(fixAdminTables(sql, findings), /wyrd_admin_clients/);
});

test('escrituras que client-write-policy ya quitó: el admin recupera su política', () => {
  const sql = 'create table public.clients (id uuid primary key);';
  const { findings } = evaluateAdminTables(mig(sql), src(), {
    hasRole: true, clientWrite: [{ path: mig()[0].path, table: 'clients' }],
  });
  assert.deepEqual(findings.map((f) => f.reason), ['admin-table-grant']);
  assert.match(fixAdminTables(sql, findings), /wyrd_admin_clients/);
  assert.deepEqual(adminTableWarnings(findings), []);
});

test('un nombre parecido no cuenta (clients_archive ≠ clients)', () => {
  const files = src({ 'src/pages/Archivo.tsx': "supabase.from('clients_archive').select('*')" });
  const { findings } = evaluateAdminTables(mig(), files, { hasRole: true });
  assert.ok(findings.every((f) => f.reason === 'admin-table-open'));
});
