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

// 2026-10-13 — Fisio Norte 9ff6c2da: `.rpc('cliente_de', { p_user_id })` contra
// `cliente_de(_user_id uuid)`. Supabase casa los argumentos por NOMBRE: cancelar
// fallaba siempre con 403 aunque el paciente existiera.
const RPC_FILES = new Map([
  ['supabase/migrations/20261013154427_fisio_norte_schema.sql', `
create table public.citas (id bigint primary key, cliente_id bigint, estado text);
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public
as $$ select true $$;
-- comentario con paréntesis (a, b) que no es función
create or replace function public.cliente_de(_user_id uuid)
returns bigint language sql stable security definer set search_path = public
as $$ select 1::bigint $$;`],
  ['supabase/functions/cancel-appointment/index.ts', `
    const { data } = await supabaseAdmin
      .rpc('cliente_de', { p_user_id: uid });
    const { data: ok } = await supabase.rpc('has_role', { _user_id: uid, _role: 'admin' });
    const { data: x } = await supabase.rpc('cancelar_cita', { _id: id });`],
]);

test('rpc: argumento con nombre distinto al parámetro → error; los correctos no', () => {
  const m = findColumnMismatches(RPC_FILES, { checkUnknownTables: false });
  assert.deepEqual(m.map((x) => `${x.kind}:${x.table}.${x.column}`), ['param:cliente_de.p_user_id']);
  assert.match(contractErrorMessage(m[0]), /cliente_de\(_user_id\)/);
  assert.match(contractErrorMessage(m[0]), /by NAME/);
});

test('rpc: función que ninguna migración crea sólo cuenta si el pedido trae migración', () => {
  const m = findColumnMismatches(RPC_FILES, { checkUnknownTables: true });
  assert.deepEqual(m.map((x) => `${x.kind}:${x.table}`).sort(), ['function:cancelar_cita', 'param:cliente_de']);
});

// 2026-10-14 (Samuel): con login, siempre "¿Olvidaste tu contraseña?".
import { findMissingPasswordRecovery } from '../src/utils/columnContract.js';
test('login sin recuperar contraseña → aviso al reparador con las rutas citadas; con recuperación, nada', () => {
  const sinRecuperar = new Map([
    ['src/components/auth/LoginForm.tsx', "const { error } = await supabase.auth.signInWithPassword({ email, password });"],
    ['src/App.tsx', 'export default function App() {}'],
  ]);
  const m = findMissingPasswordRecovery(sinRecuperar);
  assert.deepEqual(m.map((x) => `${x.kind}:${x.path}:${x.line}`), ['recovery:src/components/auth/LoginForm.tsx:1']);
  const msg = contractErrorMessage(m[0]);
  assert.match(msg, /'src\/pages\/ResetPassword\.tsx'/);
  assert.match(msg, /'src\/App\.tsx'/);
  assert.match(msg, /resetPasswordForEmail/);
  const conRecuperar = new Map([...sinRecuperar, ['src/lib/auth.ts', 'await supabase.auth.resetPasswordForEmail(email, opts);']]);
  assert.deepEqual(findMissingPasswordRecovery(conRecuperar), []);
  assert.deepEqual(findMissingPasswordRecovery(new Map([['src/App.tsx', 'x']])), []);
});
