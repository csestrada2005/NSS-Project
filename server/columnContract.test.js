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

// 2026-10-27 — Pilates 4fa54e70: "Could not find the function public.crear_reserva(p_clase_id, p_fecha_hora)". Supabase casa la función
// por el CONJUNTO de nombres: falta un obligatorio, o sobra uno → no existe. Y una página que este pedido no tocó también se rompe
// cuando una migración nueva cambia la función.
const FN_SQL = (sig) => ['supabase/migrations/20261026062759_pilates.sql', `create or replace function public.crear_reserva(${sig}) returns uuid language plpgsql security definer set search_path = public as $$ begin return gen_random_uuid(); end; $$;`];
const PAGE = (call) => ['src/components/ReservaForm.tsx', `await supabase.rpc('crear_reserva', ${call});`];
const kinds = (files, opts) => findColumnMismatches(new Map(files), { checkUnknownTables: true, ...opts }).map((m) => `${m.kind}:${m.table}:${m.column}`);

test('rpc: falta un parámetro obligatorio → firma; con default, o completo, no', () => {
  const page = PAGE('{ p_clase_id: id, p_fecha_hora: when }');
  assert.deepEqual(kinds([FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz, p_notas text'), page]), ['signature:crear_reserva:p_clase_id, p_fecha_hora']);
  assert.deepEqual(kinds([FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz, p_notas text default null'), page]), []);
  assert.deepEqual(kinds([FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz, p_notas text = null'), page]), []);
  assert.deepEqual(kinds([FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz'), page]), []);
  const msg = contractErrorMessage(findColumnMismatches(new Map([FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz, p_notas text'), page]), {})[0]);
  assert.match(msg, /crear_reserva\(p_clase_id, p_fecha_hora, p_notas\)/);
  assert.match(msg, /EXACT set/);
});

test('rpc: sobrecargas (cada una es válida por sí sola; mezclarlas no); mismo tipo reemplaza; drop function quita la firma', () => {
  const two = ['supabase/migrations/20261026062759_pilates.sql', `
create function public.crear_reserva(p_clase_id uuid) returns uuid language sql as $$ select gen_random_uuid() $$;
create function public.crear_reserva(p_nombre text, p_correo text) returns uuid language sql as $$ select gen_random_uuid() $$;`];
  assert.deepEqual(kinds([two, PAGE('{ p_clase_id: id }')]), []);
  assert.deepEqual(kinds([two, PAGE('{ p_nombre: n, p_correo: c }')]), []);
  assert.deepEqual(kinds([two, PAGE('{ p_clase_id: id, p_nombre: n }')]).map((k) => k.split(':')[0]), ['signature']);
  const dropped = ['supabase/migrations/20261026105719_fix.sql', 'drop function if exists public.crear_reserva(uuid, timestamptz);\ncreate function public.has_role(_u uuid) returns boolean language sql as $$ select true $$;'];
  assert.deepEqual(kinds([FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz'), dropped, PAGE('{ p_clase_id: id, p_fecha_hora: when }')]).map((k) => k.split(':')[0]), ['function']);
  const redefined = ['supabase/migrations/20261026105719_fix.sql', `drop function public.crear_reserva(uuid, timestamptz);
create function public.crear_reserva(p_clase_id uuid, p_notas text) returns uuid language sql as $$ select gen_random_uuid() $$;`];
  assert.deepEqual(kinds([FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz'), redefined, PAGE('{ p_clase_id: id, p_fecha_hora: when }')]), ['param:crear_reserva:p_fecha_hora']);
});

test('rpc: argumentos que no se pueden leer (variable, spread) no cuentan como faltantes', () => {
  const fn = FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz');
  assert.deepEqual(kinds([fn, PAGE('payload')]), []);
  assert.deepEqual(kinds([fn, PAGE('{ ...payload }')]), []);
  assert.deepEqual(kinds([fn, ['src/a.tsx', "await supabase.rpc('crear_reserva');"]]).map((k) => k.split(':')[0]), ['signature']);
  assert.deepEqual(kinds([FN_SQL(''), ['src/a.tsx', "await supabase.rpc('crear_reserva');"]]), []);
});

test('rpc: una página que este pedido NO tocó se revisa si el pedido trae migración (rpcAllFiles), sólo contra funciones que las migraciones definen', () => {
  const files = [FN_SQL('p_clase_id uuid, p_fecha_hora timestamptz, p_notas text'), PAGE('{ p_clase_id: id, p_fecha_hora: when }'), ['src/b.tsx', "await supabase.rpc('de_supabase', { x: 1 });"]];
  assert.deepEqual(kinds(files, { onlyPaths: ['supabase/migrations/20261026062759_pilates.sql'] }), [], 'sin rpcAllFiles sólo se juzga lo que cambió');
  assert.deepEqual(kinds(files, { onlyPaths: ['supabase/migrations/20261026062759_pilates.sql'], rpcAllFiles: true }).map((k) => k.split(':').slice(0, 2).join(':')), ['signature:crear_reserva'],
    'la página sin tocar se revisa; la función desconocida de una página sin tocar no se inventa');
});
