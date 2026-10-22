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
  estado text not null default 'pendiente' check (estado in ('pendiente', 'confirmada', 'cancelada')),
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
  assert.equal(issues.find((i) => i.kind === 'send-fixed-field')?.detail, 'estado'); // la base ya fija estado (default)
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

// 2026-10-21 (corrección de Samuel): "estado" también es la entidad federativa. Decide la columna, no el nombre.
const CONTACT = `
create table public.cotizaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  estado text not null,
  total numeric,
  created_at timestamptz not null default now()
);
create table public.pedidos_web (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobado'))
);
create policy "visitors" on public.cotizaciones for insert to anon with check (true);
create policy "visitors2" on public.pedidos_web for insert to anon with check (true);
`;
const withContact = (code) => new Map([['supabase/migrations/20261021000001_c.sql', CONTACT], ['src/components/F.tsx', code]]);
const kindsOf = (code) => findPublicFormIssues(withContact(code)).map((i) => `${i.kind}:${i.detail}`);

test('estado = entidad federativa (sin default ni check) es un dato del visitante: sin aviso', () => {
  assert.deepEqual(kindsOf(`await supabase.from('cotizaciones').insert({ nombre: n, estado: 'Puebla' });`), []);
});

test('estado con default en la base → aviso "send-fixed-field" (no función, no reparación)', () => {
  assert.deepEqual(kindsOf(`await supabase.from('pedidos_web').insert({ nombre: n, estado: 'pendiente' });`), ['send-fixed-field:estado']);
});

test('estado de tipo estatus (enum / check en la columna / check de tabla): con default constante → send-fixed-field; sin default → status-no-default', () => {
  const mig = `create type public.estado_t as enum ('a','b');
create table public.t1 (id uuid primary key default gen_random_uuid(), estado public.estado_t not null default 'a');
create table public.t2 (id uuid primary key default gen_random_uuid(), estado text not null default 'x' check (estado in ('x','y')));
create table public.t3 (id uuid primary key default gen_random_uuid(), estado text not null default 'x', constraint t3_chk check (estado in ('x','y')));
create table public.t4 (id uuid primary key default gen_random_uuid(), estado public.estado_t not null);
create table public.t5 (id uuid primary key default gen_random_uuid(), estado text not null check (estado in ('x','y')));`;
  const kindOf = (t) => findPublicFormIssues(new Map([['supabase/migrations/20261021000002_t.sql', mig], ['src/components/F.tsx', `await supabase.from('${t}').insert({ estado: v });`]]))
    .map((i) => i.kind);
  for (const t of ['t1', 't2', 't3']) assert.deepEqual(kindOf(t), ['send-fixed-field'], t);
  for (const t of ['t4', 't5']) assert.deepEqual(kindOf(t), ['status-no-default'], t);
});

test('default constante que NO es un estatus (estado de una dirección) o default de fecha → dato del visitante; now() en created_at → aviso', () => {
  const mig = `create table public.c (
  id uuid primary key default gen_random_uuid(),
  estado text not null default 'Puebla',
  fecha date not null default current_date,
  created_at timestamptz not null default now()
);`;
  const run = (keys) => findPublicFormIssues(new Map([['supabase/migrations/20261021000003_c.sql', mig], ['src/components/F.tsx', `await supabase.from('c').insert({ ${keys} });`]])).map((i) => `${i.kind}:${i.detail}`);
  assert.deepEqual(run("estado: 'Puebla'"), []);
  assert.deepEqual(run('fecha: f'), []);
  assert.deepEqual(run('created_at: n'), ['send-server-default:created_at']);
});

test('columna que las migraciones no conocen → "no verificable" (aviso), nunca reparación', () => {
  assert.deepEqual(kindsOf(`await supabase.from('otra').insert({ estado: 'Puebla' });`), ['unverifiable:estado']);
});

test('valores que calcula el servidor (total, precio, descuento…) → debe ser función, por nombre', () => {
  const k = kindsOf(`await supabase.from('cotizaciones').insert({ nombre: n, total: 100 });`);
  assert.ok(k[0].startsWith('must-be-function:') && /total/.test(k[0]));
});

test('las recetas form-safe y form-function dicen las mismas tres condiciones que el lint', async () => {
  const { loadActivePatterns } = await import('./patternSync.js');
  const all = await loadActivePatterns();
  const safe = all.find((p) => p.id === 'nebu-public-form-safe');
  const fn = all.find((p) => p.id === 'nebu-public-form-function');
  const text = (p) => [p.triggerDescription, ...p.rules].join(' ');
  for (const re of [/ONE table/, /required column pointing to a table visitors cannot write/, /total, price, discount, availability/, /nebu-public-form-function/]) {
    assert.match(text(safe), re);
  }
  for (const re of [/SEVERAL tables/, /required (?:key|column)[^.]*table visitors cannot write/, /total, price, discount, availability/]) {
    assert.match(text(fn), re);
  }
  assert.doesNotMatch(text(fn), /status, total/); // el estatus lo fija la base, no obliga a usar función
});

test('una lista cerrada de entidades federativas (check o enum) NO es un estatus: CDMX, Chiapas, Baja California… cuentan igual que Puebla', () => {
  const mig = `create type public.estado_mx as enum ('CDMX', 'Chiapas', 'Baja California', 'Puebla');
create table public.a (id uuid primary key default gen_random_uuid(), estado text not null default 'Puebla' check (estado in ('Puebla', 'Ciudad de México', 'Chiapas', 'Baja California')));
create table public.b (id uuid primary key default gen_random_uuid(), estado public.estado_mx not null default 'CDMX');
create table public.c (id uuid primary key default gen_random_uuid(), estado text not null, constraint c_chk check (estado in ('Yucatán', 'Oaxaca', 'Sonora')));
create table public.d (id uuid primary key default gen_random_uuid(), estado text not null default 'pendiente' check (estado in ('pendiente', 'activo', 'Puebla')));`;
  const run = (t) => findPublicFormIssues(new Map([['supabase/migrations/20261021000009_mx.sql', mig], ['src/components/F.tsx', `await supabase.from('${t}').insert({ estado: v });`]])).map((i) => i.kind);
  for (const t of ['a', 'b', 'c']) assert.deepEqual(run(t), [], t); // sin estatus, sin aviso, sin "no verificable"
  assert.deepEqual(run('d'), ['send-fixed-field']); // un solo estado suelto entre estatus reales sigue siendo un estatus
});

test('.from(variable) que escribe en una página pública → "no verificable" con el archivo; lecturas y Array.from no', () => {
  const run = (code) => findPublicFormIssues(new Map([['supabase/migrations/20261021000010_v.sql', MIGRATION], ['src/components/V.tsx', code]]))
    .map((i) => `${i.kind}:${i.path}:${i.detail}`);
  assert.deepEqual(run(`await supabase.from(tabla).insert({ nombre: n });`), ['unverifiable:src/components/V.tsx:from(variable)']);
  assert.deepEqual(run(`await supabase!\n  .from(cfg.table)\n  .upsert(row);`), ['unverifiable:src/components/V.tsx:from(variable)']);
  assert.deepEqual(run(`const { data } = await supabase.from(tabla).select('*'); const a = Array.from(xs); supabase.storage.from(bucket).upload(f, b);`), []);
});

test('Bloque A: .insert(…).select()/.single() en una página pública → insert-read-back; insert solo, y select de otra consulta, no', () => {
  const run = (code) => findPublicFormIssues(new Map([['supabase/migrations/20261021000011_rb.sql', MIGRATION], ['src/components/V.tsx', code]]))
    .filter((i) => i.kind === 'insert-read-back').map((i) => i.table);
  assert.deepEqual(run(`const { data } = await supabase.from('reservas').insert({ nombre: n }).select().single();`), ['reservas']);
  assert.deepEqual(run(`await supabase.from('reservas')
  .insert({ nombre: n })
  .select('id');`), ['reservas']);
  assert.deepEqual(run(`const { error } = await supabase.from('reservas').insert({ nombre: n });`), []);
  assert.deepEqual(run(`const { error } = await supabase.from('reservas').insert({ nombre: n }); const r = await supabase.from('reservas').select('*');`), []);
});
