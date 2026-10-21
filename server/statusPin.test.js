import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStatusPins, applyStatusPins, anonInsertPolicies } from '../src/utils/statusPin.js';
import { findPublicFormIssues } from '../src/utils/publicFormGuard.js';

// 2026-10-21 — B-2: la política de INSERT abierta fija lo que el visitante no debe elegir, por COLUMNA.
const MIG = `
create type public.estado_t as enum ('pendiente', 'confirmada');
create table public.reservas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  estado public.estado_t not null default 'pendiente',
  created_at timestamptz not null default now()
);
create table public.cotizaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  estado text not null default 'Puebla',
  notas text default '',
  cantidad integer not null default 1,
  created_at timestamptz not null default now()
);
create table public.sin_default (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  estado text not null check (estado in ('pendiente', 'aprobada'))
);
alter table public.reservas enable row level security;
create policy "visitors reservas" on public.reservas for insert to anon with check (length(nombre) between 1 and 120);
create policy "visitors cotiz" on public.cotizaciones for insert to anon with check (true);
create policy "visitors sd" on public.sin_default for insert to anon with check (true);
create policy "admins reservas" on public.reservas for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
`;
const PATH = 'supabase/migrations/20261021000000_x.sql';
const run = (code, sql = MIG) => {
  const files = new Map([[PATH, sql], ...Object.entries(code)]);
  return evaluateStatusPins(files, [{ path: PATH, sql }]);
};
const cols = (r) => r.pins.map((p) => `${p.table}.${p.column}=${p.literal}${p.sent ? '!sent' : ''}`).sort();

test('estatus con default constante y el formulario NO lo manda → se fija en el with check, sin IA', () => {
  const r = run({ 'src/components/R.tsx': `await supabase.from('reservas').insert({ nombre: n });` });
  assert.ok(cols(r).includes("reservas.estado='pendiente'"));
  const fixed = applyStatusPins(MIG, r.pins);
  assert.match(fixed, /with check \(\(length\(nombre\) between 1 and 120\) and estado = 'pendiente'\)/);
  // created_at (now()) no es constante: nunca se fija
  assert.ok(!cols(r).some((c) => c.includes('created_at')));
});

test('estatus con default constante y el formulario SÍ lo manda → send-fixed-field (quitar campo) y se fija junto', () => {
  const code = { 'src/components/R.tsx': `await supabase.from('reservas').insert({ nombre: n, estado: 'pendiente' });` };
  const r = run(code);
  assert.ok(cols(r).includes("reservas.estado='pendiente'!sent"));
  const issue = findPublicFormIssues(new Map([[PATH, MIG], ...Object.entries(code)])).find((i) => i.kind === 'send-fixed-field');
  assert.equal(issue?.detail, 'estado'); // la reparación de código quita ese campo
});

test('default constante que NO es estatus: si lo manda es dato del visitante; si no lo manda se fija', () => {
  const sends = run({ 'src/components/C.tsx': `await supabase.from('cotizaciones').insert({ nombre: n, estado: 'Puebla', cantidad: 3 });` });
  assert.ok(!cols(sends).some((c) => c.startsWith('cotizaciones.estado')), 'estado: "Puebla" no se toca');
  assert.ok(!cols(sends).some((c) => c.startsWith('cotizaciones.cantidad')), 'lo que manda el visitante no se toca');
  assert.ok(cols(sends).includes("cotizaciones.notas=''"), 'lo que no manda y tiene default constante se fija');
  const none = run({});
  assert.ok(cols(none).includes("cotizaciones.estado='Puebla'"));
  assert.ok(cols(none).includes('cotizaciones.cantidad=1'));
});

test('el formulario no se puede leer (spread / función) → sólo se fijan los estatus', () => {
  const r = run({ 'src/components/C.tsx': `await supabase.from('cotizaciones').insert({ ...datos });` });
  assert.deepEqual(cols(r).filter((c) => c.startsWith('cotizaciones')), []);
  const r2 = run({ 'src/components/R.tsx': `await supabase.from('reservas').insert(construir(x));` });
  assert.ok(cols(r2).includes("reservas.estado='pendiente'"));
});

test('estatus SIN default → reparación con IA (no se puede inferir), nunca se inventa el default', () => {
  const r = run({});
  assert.deepEqual(r.noDefault.map((x) => `${x.table}.${x.column}`), ['sin_default.estado']);
  assert.ok(!cols(r).some((c) => c.startsWith('sin_default')));
});

test('idempotente, política sin with check, y la política de admin no se toca', () => {
  const r = run({});
  const once = applyStatusPins(MIG, r.pins);
  const again = run({}, once);
  assert.equal(applyStatusPins(once, again.pins), once);
  const sinCheck = `${MIG.split('create policy')[0]}create policy "v" on public.reservas for insert to anon;`;
  const fixed = applyStatusPins(sinCheck, run({}, sinCheck).pins);
  assert.match(fixed, /with check \(estado = 'pendiente'\);/);
  assert.match(once, /create policy "admins reservas" on public\.reservas for all to authenticated using \(public\.has_role\(auth\.uid\(\), 'admin'\)\) with check \(public\.has_role\(auth\.uid\(\), 'admin'\)\);/);
  assert.deepEqual(anonInsertPolicies(MIG).map((p) => p.policy).sort(), ['visitors cotiz', 'visitors reservas', 'visitors sd']);
});

test('una política que ya fija la columna no se vuelve a tocar', () => {
  const sql = MIG.replace("with check (length(nombre) between 1 and 120)", "with check (length(nombre) between 1 and 120 and estado = 'pendiente')");
  const r = run({}, sql);
  assert.ok(!cols(r).some((c) => c.startsWith('reservas.estado')));
});
