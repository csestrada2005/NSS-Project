import { test } from 'node:test';
import assert from 'node:assert/strict';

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

test('la instrucción de reparación pide filas propias con la forma correcta y prohíbe lo abierto', async () => {
  const { findingInstruction } = await import('../src/utils/securityFix.js');
  const text = findingInstruction({ kind: 'client_table_own', table: 'citas' });
  assert.match(text, /select id from public\.clientes where user_id = auth\.uid\(\)/);
  assert.match(text, /NEVER using \(true\)/);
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
