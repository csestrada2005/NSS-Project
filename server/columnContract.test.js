import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findColumnMismatches, tableColumnsFromMigrations, columnUsesInCode, contractErrorMessage, contractTelemetry } from '../src/utils/columnContract.js';

// 2026-10-13 — Fisio Norte 57d7d96a: compila y se ve bien en el editor, pero
// publicado el formulario y "Cancelar" fallan siempre (nombres distintos).
const MIGRATION = `
-- CONTACT MESSAGES (private, no status column)
create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  message text not null,
  reviewed boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  scheduled_at timestamptz not null,
  status text not null default 'pending',
  constraint appointments_status_chk check (status in ('pending', 'cancelled'))
);
alter table public.appointments add column if not exists notes text;
`;
const FILES = new Map([
  ['supabase/migrations/20261013042612_create_fisioncore_schema.sql', MIGRATION],
  ['supabase/functions/submit-contact/index.ts', `
    const { error: insertError } = await supabase
      .from('contact_messages')
      .insert({ name: trimmedName, email: trimmedEmail, message: trimmedMessage, status: 'pending' });`],
  ['src/components/sections/PatientAppointmentsSection.tsx', `
    const { data } = await supabase.from('citas').select('id, fecha, estado').order('fecha');
    const { error } = await supabase
      .from('citas')
      .update({ estado: 'cancelada' })
      .eq('id', id);`],
  ['src/components/sections/AdminAppointmentsSection.tsx', `
    const { data } = await supabase
      .from('appointments')
      .select('id, scheduled_at, status, notes, patient:profiles(full_name)')
      .eq('status', 'pending');
    await supabase.from('appointments').update({ status: newStatus, ...extra }).eq('id', id);`],
]);

test('columnas desde CREATE TABLE y ALTER … ADD COLUMN, sin restricciones ni comentarios', () => {
  const t = tableColumnsFromMigrations(FILES);
  assert.deepEqual([...t.get('appointments').columns].sort(), ['id', 'notes', 'patient_id', 'scheduled_at', 'status']);
  assert.ok(!t.get('contact_messages').columns.has('status'));
});

test('usos: insert/update (sin spread), select (sin relaciones) y filtros', () => {
  const uses = columnUsesInCode(FILES.get('src/components/sections/AdminAppointmentsSection.tsx'));
  assert.deepEqual([...new Set(uses.map((u) => u.column))].sort(), ['id', 'notes', 'scheduled_at', 'status']);
});

test('Fisio Norte: el formulario (status) y "Cancelar" (tabla citas) caen; el admin correcto no', () => {
  const all = findColumnMismatches(FILES, { checkUnknownTables: true });
  assert.deepEqual(all.map((m) => `${m.kind}:${m.table}.${m.column ?? ''}`).sort(),
    ['column:contact_messages.status', 'table:citas.']);
  assert.match(contractErrorMessage(all.find((m) => m.kind === 'column')), /'supabase\/migrations\/20261013042612_create_fisioncore_schema\.sql'/);
});

test('sólo los archivos de este pedido; sin migración en el pedido, una tabla desconocida no cuenta', () => {
  const onlyForm = findColumnMismatches(FILES, { onlyPaths: ['supabase/functions/submit-contact/index.ts'], checkUnknownTables: true });
  assert.equal(onlyForm.length, 1);
  const noMigrationTurn = findColumnMismatches(FILES, { checkUnknownTables: false });
  assert.deepEqual(noMigrationTurn.map((m) => m.kind), ['column']);
});

test('marca del log', () => {
  assert.equal(contractTelemetry(0, 0), '');
  assert.equal(contractTelemetry(5, 0), ' [CONTRACT:5->0]');
});
