import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateClientTables, fixAdminTables, hasOwnRowsPolicy, clientTableWarnings } from '../src/utils/rlsPolicyGuard.js';

// 2026-10-21 — entrega 3 del cierre de B: tablas del panel de cliente = filas propias.
const SRC = (extra = {}) => new Map([
  ['src/pages/cliente/MisCitas.tsx', `await supabase.from('citas').select('*'); await supabase.from('documentos').select('*');`],
  ...Object.entries(extra),
]);
const sql = (body) => [{ path: 'supabase/migrations/20261021000000_x.sql', sql: body }];
const OWN = `create policy "own citas" on public.citas for select to authenticated using (cliente_id in (select id from public.clientes where user_id = auth.uid()));`;
const OPEN = `create policy "citas select" on public.citas for select to authenticated using (true);`;
const kinds = (r) => r.findings.map((f) => `${f.reason}:${f.table}:${f.command}`);

test('(a) SELECT using (true) en una tabla que sólo lee el panel de cliente → grave; se quita y queda el admin', () => {
  const r = evaluateClientTables(sql(OPEN), SRC(), { hasRole: true });
  assert.deepEqual(kinds(r), ['client-table-open:citas:SELECT']);
  assert.equal(r.findings[0].needsOwnPolicy, true);
  const fixed = fixAdminTables(OPEN, r.findings);
  assert.ok(!/using \(true\)/.test(fixed));
  assert.match(fixed, /wyrd_admin_citas/);
  assert.deepEqual(evaluateClientTables(sql(fixed), SRC(), { hasRole: true }).findings, []); // idempotente
  assert.equal(fixAdminTables(fixed, r.findings), fixed);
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
  assert.equal(fixAdminTables(OPEN, r.findings), OPEN);
});

test('(e) sin módulo de cuentas no se corrige solo: aviso', () => {
  const r = evaluateClientTables(sql(OPEN), SRC(), { hasRole: false });
  assert.equal(r.findings[0].fixable, false);
  assert.equal(fixAdminTables(OPEN, r.findings), OPEN);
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
  assert.equal(hasOwnRowsPolicy(OWN, 'citas'), true);
  assert.equal(hasOwnRowsPolicy(OPEN, 'citas'), false);
  assert.equal(hasOwnRowsPolicy(`create policy "a" on public.citas for all to authenticated using (public.has_role(auth.uid(), 'admin'));`, 'citas'), false);
  assert.equal(hasOwnRowsPolicy(`create policy "r" on public.citas for select to authenticated using (public.has_role(auth.uid(), 'cliente'));`, 'citas'), false);
  assert.equal(hasOwnRowsPolicy(OWN, 'otra'), false);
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
