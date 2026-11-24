import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  quotedIn, allowedInfra, filterPatterns, existingInfra, planInfraPaths, dropPoliciesWithUndefinedRoleFns,
  infraUnrequestedTelemetry,
} from '../src/utils/infraLock.js';

// Candado de infraestructura (2026-10-16): la IA cita la frase del pedido; aquí
// sólo se verifica que la cita esté tal cual. Las palabras sueltas no deciden.

test('la cita tiene que estar tal cual en el pedido (sin acentos ni mayúsculas)', () => {
  const pedido = 'Florería en Puebla con TIENDA EN LÍNEA y pagos con tarjeta';
  assert.equal(quotedIn('tienda en linea', pedido), true);
  assert.equal(quotedIn('pagos con tarjeta', pedido), true);
  assert.equal(quotedIn('pagos en línea', pedido), false); // parafraseada: no cuenta
  assert.equal(quotedIn('con', pedido), false); // demasiado corta
});

test('I-2 / I-3: sin cita, la receta de pagos se quita; con cita, se queda', () => {
  const sin = allowedInfra({ claims: [], request: 'Una florería en Puebla' });
  assert.deepEqual(filterPatterns(['supabase-ecommerce-subscription', 'framer-motion-hero-entrance'], sin.allowed),
    { kept: ['framer-motion-hero-entrance'], removed: [{ id: 'supabase-ecommerce-subscription', kind: 'payments' }] });
  const con = allowedInfra({
    claims: [{ kind: 'payments', quote: 'tienda en línea y pagos con tarjeta' }],
    request: 'Florería con tienda en línea y pagos con tarjeta',
  });
  assert.deepEqual(filterPatterns(['supabase-ecommerce-subscription', 'stripe-checkout-webhook', 'mercadopago-checkout'], con.allowed).removed, []);
  assert.deepEqual(filterPatterns(['mercadopago-checkout'], sin.allowed).removed, [{ id: 'mercadopago-checkout', kind: 'payments' }]);
});

test('una cita inventada no habilita nada', () => {
  const v = allowedInfra({ claims: [{ kind: 'auth', quote: 'panel de administración' }], request: 'empresa de paneles solares' });
  assert.equal(v.allowed.size, 0);
  assert.equal(v.rejected.length, 1);
});

test('I-4: lo que el proyecto ya tiene sigue permitido al editar', () => {
  const files = new Map([
    ['supabase/migrations/20261013_x.sql', 'create table pacientes (user_id uuid); create function public.has_role() …'],
    ['src/context/AuthContext.tsx', 'supabase.auth.signInWithPassword'],
  ]);
  assert.deepEqual([...existingInfra(files)].sort(), ['auth', 'data']);
  const v = allowedInfra({ claims: [], request: 'agrega la columna teléfono a pacientes', files });
  assert.deepEqual(filterPatterns(['nebu-client-owned-rows', 'nebu-public-form-safe'], v.allowed).removed, []);
});

test('el plan con infraestructura se detecta y se marca', () => {
  const steps = [{ file_path: 'src/pages/Index.tsx' }, { file_path: 'supabase/migrations/1_x.sql' }, { file_path: 'supabase/functions/a/index.ts' }];
  assert.deepEqual(planInfraPaths(steps), ['supabase/migrations/1_x.sql', 'supabase/functions/a/index.ts']);
  assert.equal(infraUnrequestedTelemetry(planInfraPaths(steps)), '[INFRA_UNREQUESTED:1_x.sql,index.ts]');
});

test('I-6: una política con has_role() en un proyecto sin roles se quita (Pan de Casa)', () => {
  const sql = [
    'create table public.contact_messages (id uuid primary key);',
    'alter table public.contact_messages enable row level security;',
    '-- Public INSERT policy',
    'create policy "visitors send contact messages" on public.contact_messages for insert to anon with check (true);',
    '-- Admin policy',
    'create policy "admins manage contact messages"',
    '  on public.contact_messages for all to authenticated',
    "  using  (public.has_role(auth.uid(), 'admin'))",
    "  with check (public.has_role(auth.uid(), 'admin'));",
    '',
  ].join('\n');
  const out = dropPoliciesWithUndefinedRoleFns(sql, []);
  assert.deepEqual(out.removed, ['admins manage contact messages']);
  assert.match(out.sql, /visitors send contact messages/);
  assert.doesNotMatch(out.sql, /has_role|Admin policy/);
  // Con la función definida en otra migración del proyecto, no se toca.
  const defined = dropPoliciesWithUndefinedRoleFns(sql, ['create or replace function public.has_role(_user_id uuid, _role text) returns boolean …']);
  assert.deepEqual(defined.removed, []);
});
