import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appliesTo, patternsForStep, sortByPriority } from '../src/utils/patternRouting.js';

// 2026-10-12 (T3): cada paso recibe sólo sus patrones. Caso real: la clínica
// dental pidió 10 y el tope de 3 tiró el formulario público, "el cliente ve lo
// suyo" y el alta de usuarios.

const CLINIC_PICK = [
  'supabase-react-auth-context', 'nebu-roles-has-role', 'nebu-password-recovery', 'nebu-admin-user-management',
  'nebu-public-form-safe', 'nebu-client-owned-rows', 'saas-protected-dashboard-shell', 'react-context-rbac',
  'supabase-entity-crm-pattern', 'rhf-zod-validation',
];
const block = (id, size = 2000) => ({ id, text: `=== PATTERN: ${id} ===\n${'x'.repeat(size)}` });
const BLOCKS = sortByPriority(CLINIC_PICK).map((id) => block(id));
const idsFor = (path, desc = '') => patternsForStep(BLOCKS, path, desc).ids;

test('prioridad: lo que protege datos va primero; el resto en el orden del clasificador', () => {
  assert.deepEqual(sortByPriority(CLINIC_PICK).slice(0, 4),
    ['nebu-roles-has-role', 'nebu-public-form-safe', 'nebu-client-owned-rows', 'nebu-admin-user-management']);
  assert.deepEqual(sortByPriority(['rhf-zod-validation', 'framer-motion-hero-entrance']),
    ['rhf-zod-validation', 'framer-motion-hero-entrance']);
});

test('la migración recibe los de SQL, no los de pantalla', () => {
  const ids = idsFor('supabase/migrations/20261012_roles_and_tables.sql', 'Create roles, solicitudes and citas tables with RLS');
  assert.deepEqual(ids.slice(0, 3), ['nebu-roles-has-role', 'nebu-public-form-safe', 'nebu-client-owned-rows']);
  assert.ok(!ids.includes('saas-protected-dashboard-shell'));
  assert.ok(!ids.includes('rhf-zod-validation'));
});

test('la función de alta de usuarios recibe su patrón', () => {
  assert.ok(idsFor('supabase/functions/admin-users/index.ts', 'Create patient accounts').includes('nebu-admin-user-management'));
});

// 2026-10-13: contact-submit (barbería) y submit-contact (clínica) recibían el
// alta de usuarios: toda función del servidor la recibía. Se decide por el nombre.
test('la función del servidor del formulario recibe el formulario público, no el alta de usuarios', () => {
  for (const path of ['supabase/functions/contact-submit/index.ts', 'supabase/functions/submit-contact/index.ts',
    'supabase/functions/create-booking/index.ts', 'supabase/functions/solicitud-cita/index.ts']) {
    assert.ok(appliesTo('nebu-public-form-safe', path, 'Handles the request and creates an account if needed'), path);
    assert.ok(!appliesTo('nebu-admin-user-management', path, 'Handles the request'), path);
  }
});

test('las funciones de usuarios siguen con el alta de usuarios, aunque digan "form"', () => {
  for (const path of ['supabase/functions/admin-users/index.ts', 'supabase/functions/invite-staff/index.ts',
    'supabase/functions/create-user-from-form/index.ts']) {
    assert.ok(appliesTo('nebu-admin-user-management', path, 'Admin form to create accounts'), path);
  }
  assert.ok(!appliesTo('nebu-public-form-safe', 'supabase/functions/admin-users/index.ts', 'Contact form request'));
  // "form" dentro de "platform" no la vuelve formulario; y desde 2026-10-13 una
  // función cualquiera ya no recibe el alta de usuarios por defecto.
  assert.ok(!appliesTo('nebu-public-form-safe', 'supabase/functions/platform-sync/index.ts', 'Sync'));
  assert.ok(!appliesTo('nebu-admin-user-management', 'supabase/functions/platform-sync/index.ts', 'Sync'));
});

// 2026-10-13 — Fisio Norte 9ff6c2da: `cancel-appointment` recibió el formulario
// público por "appointment". Una acción sobre filas propias es "el cliente ve lo suyo".
test('acciones del cliente (cancelar, reprogramar…) reciben "el cliente ve lo suyo", no formulario ni alta', () => {
  for (const path of ['supabase/functions/cancel-appointment/index.ts', 'supabase/functions/reschedule-booking/index.ts',
    'supabase/functions/cancelar-cita/index.ts']) {
    assert.ok(appliesTo('nebu-client-owned-rows', path, 'Patient cancels own appointment'), path);
    assert.ok(!appliesTo('nebu-public-form-safe', path, 'Patient cancels own appointment'), path);
    assert.ok(!appliesTo('nebu-admin-user-management', path, 'Patient cancels own appointment'), path);
  }
  // Un formulario de reservas de visitantes sigue siendo formulario.
  assert.ok(appliesTo('nebu-public-form-safe', 'supabase/functions/create-booking/index.ts', 'Visitor booking'));
});

test('el formulario de contacto recibe el formulario público seguro y rhf', () => {
  const ids = idsFor('src/components/ContactSection.tsx', 'Contact form that inserts into solicitudes');
  assert.ok(ids.includes('nebu-public-form-safe'));
  assert.ok(ids.includes('rhf-zod-validation'));
  assert.ok(!ids.includes('nebu-roles-has-role'));
});

test('el login y el panel reciben login, panel y recuperar contraseña', () => {
  const login = idsFor('src/pages/Login.tsx', 'Login page for admin and patients');
  assert.ok(login.includes('supabase-react-auth-context'));
  assert.ok(login.includes('nebu-password-recovery'));
  // Una pantalla del panel recibe permisos y CRUD; la estructura va a rutas/layout/guardia.
  const panel = idsFor('src/pages/admin/AdminSolicitudes.tsx', 'Admin panel list of contact requests');
  assert.ok(panel.includes('react-context-rbac') && panel.includes('supabase-entity-crm-pattern'), panel.join(','));
  assert.ok(idsFor('src/App.tsx', 'Routes').includes('saas-protected-dashboard-shell'));
  assert.ok(idsFor('src/components/admin/RequireRole.tsx', 'Role guard').includes('saas-protected-dashboard-shell'));
});

test('el panel de paciente recibe "el cliente ve lo suyo"', () => {
  assert.ok(idsFor('src/pages/paciente/MisCitas.tsx', 'Patient panel: my appointments').includes('nebu-client-owned-rows'));
});

test('el pie de página no recibe patrones de seguridad', () => {
  const ids = idsFor('src/components/layout/Footer.tsx', 'Footer with brand, links and contact data from siteInfo');
  for (const id of ['nebu-roles-has-role', 'nebu-admin-user-management', 'nebu-client-owned-rows', 'saas-protected-dashboard-shell']) {
    assert.ok(!ids.includes(id), id);
  }
});

test('nunca pasa el tope por paso; si uno no cabe, entra el siguiente que sí', () => {
  const big = [block('nebu-roles-has-role', 6900), block('nebu-public-form-safe', 500)];
  const r = patternsForStep(big, 'supabase/migrations/x.sql', '', 7000);
  assert.ok(r.text.length <= 7000);
  assert.deepEqual(r.ids, ['nebu-roles-has-role']);
  const r2 = patternsForStep([block('nebu-roles-has-role', 7100), block('nebu-public-form-safe', 500)], 'supabase/migrations/x.sql', '', 7000);
  assert.deepEqual(r2.ids, ['nebu-public-form-safe']);
});

test('patrones generales de interfaz: sólo archivos de src/, nunca SQL', () => {
  assert.ok(appliesTo('framer-motion-hero-entrance', 'src/components/Hero.tsx'));
  assert.ok(!appliesTo('framer-motion-hero-entrance', 'supabase/migrations/x.sql'));
  assert.ok(!appliesTo('vector:Site footer', 'supabase/functions/x/index.ts'));
});

test('"ai"/"bot" sólo como palabra: "detail" o "botón" no traen el patrón de IA', () => {
  assert.ok(!appliesTo('serverless-ai-integration-flow', 'src/components/ServiceDetail.tsx', 'Detail with a botón'));
  assert.ok(appliesTo('serverless-ai-integration-flow', 'src/components/AsistenteChat.tsx', 'AI assistant'));
});

// Con los patrones REALES (tamaños reales), qué recibe cada paso de la clínica.
import { loadActivePatterns } from './patternSync.js';
const real = new Map((await loadActivePatterns()).map((p) => [p.id, p]));
const REAL_BLOCKS = sortByPriority(CLINIC_PICK).map((id) => {
  const p = real.get(id);
  const rules = p.rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
  return { id, text: `=== PATTERN: ${p.id} ===\n${p.triggerDescription}\n${p.codeContext}\nRULES:\n${rules}\n=== END PATTERN ===` };
});
const realFor = (path, desc) => patternsForStep(REAL_BLOCKS, path, desc);

test('tamaños reales: la migración trae roles + formulario público + cliente ve lo suyo bajo 7000', () => {
  const r = realFor('supabase/migrations/20261012_init.sql', 'Roles, solicitudes, pacientes and citas tables with RLS');
  assert.deepEqual(r.ids.slice(0, 3), ['nebu-roles-has-role', 'nebu-public-form-safe', 'nebu-client-owned-rows']);
  assert.ok(r.text.length <= 7000);
});

test('tamaños reales: el login trae login + recuperar contraseña', () => {
  const r = realFor('src/pages/Login.tsx', 'Login page for admin and patients');
  assert.ok(r.ids.includes('supabase-react-auth-context'), r.ids.join(','));
  assert.ok(r.ids.includes('nebu-password-recovery'), r.ids.join(','));
});

test('tamaños reales: los 10 que pidió el clasificador llegan a algún paso del plan', () => {
  const plan = [
    ['supabase/migrations/20261012_init.sql', 'Roles, solicitudes, pacientes and citas tables with RLS'],
    ['supabase/functions/admin-users/index.ts', 'Create patient accounts with role'],
    ['src/contexts/AuthContext.tsx', 'Auth provider with roles'],
    ['src/pages/Login.tsx', 'Login page for admin and patients'],
    ['src/App.tsx', 'Routes for public site, admin and patient panels'],
    ['src/pages/admin/AdminPacientes.tsx', 'Admin panel: manage patients'],
    ['src/hooks/usePacientes.ts', 'Hook for patients CRUD'],
    ['src/pages/paciente/MisCitas.tsx', 'Patient panel: my appointments'],
    ['src/components/ContactSection.tsx', 'Contact form inserting into solicitudes'],
  ];
  const used = new Set(plan.flatMap(([path, desc]) => realFor(path, desc).ids));
  for (const id of CLINIC_PICK) assert.ok(used.has(id), `${id} no llega a ningún paso`);
});

// 2026-10-14 (Samuel): con login siempre "¿Olvidaste tu contraseña?". Lista real
// de Fisio Norte 9ff6c2da (el clasificador no la pidió).
import { withRequiredCompanions } from '../src/utils/patternRouting.js';
test('con cualquier patrón de login se añade nebu-password-recovery; sin login no', () => {
  const fisio = ['nebu-roles-has-role', 'nebu-public-form-safe', 'nebu-client-owned-rows', 'supabase-react-auth-context',
    'saas-protected-dashboard-shell', 'react-spa-provider-routing', 'rhf-zod-validation', 'supabase-entity-crm-pattern'];
  assert.ok(withRequiredCompanions(fisio).includes('nebu-password-recovery'));
  assert.equal(withRequiredCompanions([...fisio, 'nebu-password-recovery']).filter((id) => id === 'nebu-password-recovery').length, 1);
  assert.ok(!withRequiredCompanions(['framer-motion-hero-entrance', 'nebu-public-form-safe']).includes('nebu-password-recovery'));
});

// 2026-10-22 (Pilates Brisa, 3.er intento): la receta de la función de formulario NO llegaba al paso de la migración (no cabía bajo 7000
// y se saltaba en silencio). La selección REAL de ese pedido:
const PILATES_PICK = [
  'nebu-roles-has-role', 'nebu-public-form-safe', 'nebu-public-form-function', 'nebu-client-owned-rows', 'supabase-react-auth-context',
  'nebu-password-recovery', 'saas-protected-dashboard-shell', 'scroll-reveal-interaction', 'rhf-zod-validation', 'react-spa-provider-routing',
  'react-context-rbac', 'supabase-entity-crm-pattern',
];
test('el paso de la migración recibe la receta de la función de formulario (tope propio de 12000); los demás pasos siguen en 7000', () => {
  const blocks = sortByPriority(PILATES_PICK).map((id) => {
    const p = real.get(id);
    const rules = p.rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
    return { id, text: `=== PATTERN: ${p.id} ===\n${p.triggerDescription}\n${p.codeContext}\nRULES:\n${rules}\n=== END PATTERN ===` };
  });
  const mig = patternsForStep(blocks, 'supabase/migrations/20240601000000_create_pilates_brisa.sql', 'clientes y reservas con RLS');
  assert.ok(mig.ids.includes('nebu-public-form-function'), mig.ids.join(','));
  assert.deepEqual(mig.ids.slice(0, 2), ['nebu-roles-has-role', 'nebu-public-form-safe']);
  assert.ok(mig.text.length <= 12000, String(mig.text.length));
  const page = patternsForStep(blocks, 'src/components/sections/ReservaFormSection.tsx', 'formulario de reservas');
  assert.ok(page.text.length <= 7000, String(page.text.length));
});
