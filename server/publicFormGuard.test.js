import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { findPublicFormIssues } from '../src/utils/publicFormGuard.js';
import { findColumnMismatches } from '../src/utils/columnContract.js';

// 2026-10-21 — Pilates Brisa: el formulario de reservas insertaba en `reservas`
// un objeto armado en una variable. Esquema real: reservas.cliente_id es
// obligatorio hacia clientes (cerrada a visitantes) y no existe clase_type_id.
const MIGRATION = `
create table public.clase_types (id uuid primary key default gen_random_uuid(), nombre text not null);
create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id),
  nombre text not null,
  email text not null
);
create table public.reservas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  clase text,
  fecha date not null,
  hora time not null,
  estado text not null default 'pendiente',
  notas text
);
create table public.lista_espera (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  created_at timestamptz not null default now()
);
create policy "admins clientes" on public.clientes for all using (public.has_role(auth.uid(), 'admin'));
create policy "admins reservas" on public.reservas for all using (public.has_role(auth.uid(), 'admin'));
create policy "visitors join" on public.lista_espera for insert to anon, authenticated with check (email like '%@%');
`;
const withCode = (path, code) => new Map([['supabase/migrations/20261021000000_schema.sql', MIGRATION], [path, code]]);

const REAL = 'C:/Users/Csest/Documents/nebu-referencias/ReservaForm.tsx';
const RESERVA = existsSync(REAL) ? readFileSync(REAL, 'utf8') : `
import { clases } from '@/data/clases';
const a = await supabase.from('clase_types').select('id, nombre').order('nombre');
setClaseOptions(clases.map((c) => ({ id: c.id, nombre: c.nombre })));
const payload = { nombre: n, email: e, clase_type_id: form.clase, fecha: f, hora: h, notas: null, estado: 'pendiente' as const };
const { error } = await supabase.from('reservas').insert(payload);`;

test('(a) ReservaForm real: debe ser función + respaldo de @/data/clases + columna inexistente vista', () => {
  const files = withCode('src/components/ReservaForm.tsx', RESERVA);
  const issues = findPublicFormIssues(files);
  const fn = issues.find((i) => i.kind === 'must-be-function');
  assert.equal(fn?.table, 'reservas');
  assert.match(fn.detail, /cliente_id → clientes/);
  assert.match(fn.detail, /estado/);
  assert.equal(issues.find((i) => i.kind === 'fake-fallback')?.detail, 'clases');
  // la variable ya no esconde la columna: el revisor de contrato la ve
  assert.ok(findColumnMismatches(files).some((m) => m.table === 'reservas' && m.column === 'clase_type_id'));
});

test('(b) formulario de una tabla bien hecho (lista de espera con email) → sin aviso', () => {
  const code = `const { error } = await supabase.from('lista_espera').insert({ email: values.email });`;
  assert.deepEqual(findPublicFormIssues(withCode('src/components/Espera.tsx', code)), []);
  const viaVar = `const row = { email: values.email };\nawait supabase.from('lista_espera').insert(row);`;
  assert.deepEqual(findPublicFormIssues(withCode('src/components/Espera.tsx', viaVar)), []);
});

test('(c) update/delete desde una página pública → violación; en admin/ no se juzga', () => {
  const code = `await supabase.from('reservas').update({ notas: 'x' }).eq('id', id);\nawait supabase.from('reservas').delete().eq('id', id);`;
  const kinds = findPublicFormIssues(withCode('src/pages/Reservas.tsx', code)).map((i) => i.kind);
  assert.deepEqual(kinds, ['public-mutation', 'public-mutation']);
  assert.deepEqual(findPublicFormIssues(withCode('src/pages/admin/Reservas.tsx', code)), []);
  assert.deepEqual(findPublicFormIssues(withCode('src/pages/cliente/Reservas.tsx', code)), []);
});

test('(d) objeto armado en otra función o con spread → "no verificable", nunca "bien"', () => {
  for (const code of [
    `await supabase.from('lista_espera').insert(construir(datos));`,
    `await supabase.from('lista_espera').insert({ ...a, ...b });`,
    `await supabase.from('lista_espera').insert(payloadDeOtroArchivo);`,
  ]) {
    assert.deepEqual(findPublicFormIssues(withCode('src/components/Espera.tsx', code)).map((i) => i.kind), ['unverifiable']);
  }
});

test('(e) respaldo clases.map(c => ({id: c.id…})) → violación; sin lectura de la base es dato del sitio', () => {
  const imp = `import { clases } from '@/data/clases';\n`;
  const fake = `${imp}const o = clases.map((c) => ({ id: c.id, nombre: c.nombre }));\nawait supabase.from('clase_types').select('id');`;
  assert.deepEqual(findPublicFormIssues(withCode('src/components/X.tsx', fake)).map((i) => i.kind), ['fake-fallback']);
  const staticOnly = `${imp}const o = clases.map((c) => ({ id: c.id, nombre: c.nombre }));`;
  assert.deepEqual(findPublicFormIssues(withCode('src/components/X.tsx', staticOnly)), []);
});

test('varias tablas desde una página pública → debe ser función; sólo se juzgan los archivos pedidos', () => {
  const code = `await supabase.from('lista_espera').insert({ email: e });\nawait supabase.from('clientes').insert({ nombre: n, email: e });`;
  const files = withCode('src/components/Multi.tsx', code);
  assert.ok(findPublicFormIssues(files).some((i) => i.kind === 'must-be-function' && /varias tablas/.test(i.detail)));
  assert.deepEqual(findPublicFormIssues(files, { onlyPaths: ['src/otro.tsx'] }), []);
});
