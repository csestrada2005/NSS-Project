import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRlsPolicies, removeDangerousPolicies, rlsPolicyWarnings, clientWritePolicyTelemetry, rlsFixPrompt,
} from '../src/utils/rlsPolicyGuard.js';

// 2026-10-13 — Fisio Norte 57d7d96a: el plan ordenó "patients SELECT/UPDATE
// own appointments" y la migración salió con esa política. RLS no limita
// columnas: el paciente podía cambiar fecha, servicio y notas.
const FISIO = `
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
);
alter table public.appointments enable row level security;

create policy "patients select own appointments"
  on public.appointments
  for select to authenticated
  using (patient_id = auth.uid());

-- Patients may only cancel
create policy "patients update own appointments"
  on public.appointments
  for update to authenticated
  using (patient_id = auth.uid())
  with check (
    patient_id = auth.uid()
    and status in ('pending', 'cancelled')
  );

create policy "admins update all appointments"
  on public.appointments
  for update to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

create policy "admins delete all appointments"
  on public.appointments
  for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));

create policy "patients insert own appointments"
  on public.appointments
  for insert to authenticated
  with check (patient_id = auth.uid() and status = 'pending');
`;
const run = (sql) => evaluateRlsPolicies([{ path: 'supabase/migrations/x.sql', sql }]);
const client = (v) => v.findings.filter((f) => f.reason === 'client-write-policy');

test('Fisio Norte: sólo cae el UPDATE del paciente; admin, select e insert se quedan', () => {
  const v = run(FISIO);
  assert.deepEqual(client(v).map((f) => `${f.policy}:${f.command}`), ['patients update own appointments:UPDATE']);
  const cleaned = removeDangerousPolicies(FISIO, v.findings);
  assert.doesNotMatch(cleaned, /patients update own appointments/);
  assert.doesNotMatch(cleaned, /Patients may only cancel/);
  for (const keep of ['patients select own appointments', 'admins update all appointments',
    'admins delete all appointments', 'patients insert own appointments']) {
    assert.match(cleaned, new RegExp(keep));
  }
});

test('admin "o el dueño" también cae; sin has_role (using true) también', () => {
  const mixed = `create policy "x" on public.citas for all to authenticated
    using (public.has_role(auth.uid(), 'admin') or patient_id = auth.uid());`;
  assert.equal(client(run(mixed)).length, 1);
  const open = `create policy "y" on public.citas for delete to authenticated using (true);`;
  assert.equal(client(run(open)).length, 1);
});

test('fuera de alcance: storage (archivos propios) y service_role', () => {
  const storage = `create policy "own files" on storage.objects for delete to authenticated using (owner = auth.uid());`;
  assert.equal(client(run(storage)).length, 0);
  const svc = `create policy "svc" on public.citas for all to service_role using (true);`;
  assert.equal(client(run(svc)).length, 0);
});

test('aviso en llano y marca del log', () => {
  const v = run(FISIO);
  const warnings = rlsPolicyWarnings(v.findings, 'es');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /"appointments"/);
  assert.match(warnings[0], /pídemelo con tus palabras/);
  assert.doesNotMatch(warnings[0], /función de servidor|SECURITY DEFINER|policy|política/i);
  assert.equal(clientWritePolicyTelemetry(v.findings), ' [CLIENT_WRITE_BLOCKED:appointments:patients update own appointments]');
});

test('"Arreglarlo": instrucción oculta para la IA (función, rpc, no recrear la política)', () => {
  const prompt = rlsFixPrompt(run(FISIO).findings, 'es');
  assert.match(prompt, /^Arregla el aviso de seguridad:/);
  assert.match(prompt, /appointments/);
  assert.match(prompt, /SECURITY DEFINER/);
  assert.match(prompt, /supabase\.rpc/);
  assert.match(prompt, /No la vuelvas a crear/);
  assert.equal(rlsFixPrompt([], 'es'), null);
});
