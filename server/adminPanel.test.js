import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planAdminPanels, panelConfig, ADMIN_FORMS_PATH } from '../src/utils/adminPanel.js';
import { collectForms } from '../src/utils/formRegistry.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { MODULES } from '../src/services/modules/catalog.js';

// 2026-10-23 — panel de admin automático para formularios (P1–P4, diseño de Samuel).
const MANIFEST = 'src/modules/manifest.json';
const NOW = Date.UTC(2026, 9, 23, 12, 0, 0);
const LEAD_SQL = `create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  nombre text not null,
  email text not null,
  mensaje text not null,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'contactado', 'cerrado'))
);
alter table public.contact_messages enable row level security;
create policy "visitante envía" on public.contact_messages for insert to anon with check (estado = 'nuevo');
`;
const LEAD_FORM = "await supabase.from('contact_messages').insert({ nombre: v.nombre, email: v.email, mensaje: v.mensaje });";
const PILATES_SQL = readFileSync(new URL('./fixtures/pilatesBrisaAiMigration.sql', import.meta.url), 'utf8');
const RESERVA_FORM = "await supabase.rpc('crear_reserva', { p_nombre: n, p_email: e, p_telefono: t, p_clase: c, p_fecha: f, p_hora: h });";
const SITE = JSON.stringify({ name: 'Galería', lang: 'es' });

const manifest = (extra = {}) => JSON.stringify({ version: 1, modules: { accounts: { version: '2.0.0', hash: 'x', sql: 'applied', mode: 'admin' } }, ...extra }, null, 2) + '\n';
const project = (entries, man = manifest({ adminPanels: {} })) => new Map([[MANIFEST, man], ['src/data/site.json', SITE], ...entries]);
const apply = (files, plan) => new Map([...files, ...plan.writes]);
const lead = () => project([['supabase/migrations/20261023100000_contacto.sql', LEAD_SQL], ['src/components/ContactForm.tsx', LEAD_FORM]]);

test('lead en proyecto nuevo: página Mensajes, forms.ts con columnas y estados de la migración, política sólo-admin y módulo instalado', () => {
  const files = lead();
  const plan = planAdminPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, [{ title: 'Mensajes', page: 'src/pages/admin/Mensajes.tsx' }]);
  const page = plan.writes.get('src/pages/admin/Mensajes.tsx');
  assert.match(page, /<AdminTable formulario="lead-contact_messages" \/>/);
  assert.match(page, /export default function Mensajes\(\)/);
  assert.doesNotMatch(page, /\.from\(/, 'la página no lee tablas');
  const forms = plan.writes.get(ADMIN_FORMS_PATH);
  const data = JSON.parse(forms.slice(forms.indexOf('= {') + 2, forms.lastIndexOf(';')));
  const cfg = data['lead-contact_messages'];
  assert.deepEqual(cfg.columns.map((c) => c.label), ['Recibido', 'Nombre', 'Correo', 'Mensaje']);
  assert.deepEqual(cfg.estado, { column: 'estado', label: 'Estado', values: ['nuevo', 'contactado', 'cerrado'] });
  assert.equal(cfg.orderBy, 'created_at');
  assert.equal(cfg.key, 'id');
  const policyPath = [...plan.writes.keys()].find((p) => /_wyrd_roles_admin\.sql$/.test(p));
  assert.ok(policyPath, 'migración de la política');
  assert.match(plan.writes.get(policyPath), /create policy "wyrd_admin_contact_messages" on public\.contact_messages for all to authenticated/);
  assert.match(plan.writes.get(policyPath), /if not exists \(select 1 from pg_policies/);
  const man = JSON.parse(plan.writes.get(MANIFEST));
  assert.ok(man.modules['admin-panel'], 'el módulo entra con el primer panel');
  assert.equal(man.modules.accounts.mode, 'admin', 'el módulo de cuentas no cambia');
  assert.equal(man.adminPanels['lead-contact_messages'].page, 'src/pages/admin/Mensajes.tsx');
  for (const f of MODULES.find((m) => m.id === 'admin-panel').files) assert.equal(plan.writes.get(f.path), f.content);
});

test('segunda pasada: no escribe nada (ni otra migración de políticas)', () => {
  const files = lead();
  const once = apply(files, planAdminPanels(files, files, { now: NOW }));
  const again = planAdminPanels(once, once, { now: NOW + 60_000 });
  assert.deepEqual([...again.writes.keys()], []);
});

test('sólo proyectos nuevos: sin `adminPanels` en el manifiesto no se toca nada; la primera construcción lo marca', () => {
  const old = project([['supabase/migrations/20261023100000_contacto.sql', LEAD_SQL], ['src/components/ContactForm.tsx', LEAD_FORM]], manifest());
  assert.equal(planAdminPanels(old, old, { now: NOW }), null);
  const fresh = planAdminPanels(old, old, { now: NOW, init: true });
  assert.ok(fresh.writes.has('src/pages/admin/Mensajes.tsx'));
  // Sin cuentas: sólo la marca, para cuando las tenga.
  const noAccounts = new Map([[MANIFEST, JSON.stringify({ version: 1, modules: {} })], ['src/components/ContactForm.tsx', LEAD_FORM]]);
  const marked = planAdminPanels(noAccounts, noAccounts, { now: NOW, init: true });
  assert.deepEqual([...marked.writes.keys()], [MANIFEST]);
  assert.deepEqual(JSON.parse(marked.writes.get(MANIFEST)).adminPanels, {});
  assert.equal(planAdminPanels(noAccounts, noAccounts, { now: NOW }), null);
});

test('estados: lead sin lista cerrada usa nuevo/contactado/cerrado; otro tipo sin lista muestra texto (no inventa valores)', () => {
  const schemas = tableSchemas([['supabase/migrations/1_a.sql', LEAD_SQL.replace(/ check \(estado in \([^)]*\)\)/, '')]]);
  assert.deepEqual(panelConfig({ id: 'lead-contact_messages', tipo: 'lead', tabla: 'contact_messages' }, schemas).estado.values, ['nuevo', 'contactado', 'cerrado']);
  const noList = PILATES_SQL.replace(/\n\s*check \(estado in \([^)]*\)\),/, ',');
  const s2 = tableSchemas([['supabase/migrations/1_a.sql', noList]]);
  assert.equal(panelConfig({ id: 'reserva-crear_reserva', tipo: 'reserva', escribe: ['clientes', 'reservas'] }, s2).estado.values, null);
});

test('reserva (SQL real de Pilates): la principal es reservas, la ficha clientes sale como columnas y los estados son los suyos', () => {
  const files = project([['supabase/migrations/20261021104610_pilates.sql', PILATES_SQL], ['src/components/ReservaForm.tsx', RESERVA_FORM]]);
  const [form] = collectForms(files);
  assert.deepEqual(form.escribe, ['clientes', 'reservas'], 'el registro guarda dónde escribe la función');
  const plan = planAdminPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, [{ title: 'Reservas', page: 'src/pages/admin/Reservas.tsx' }]);
  const cfg = panelConfig(form, tableSchemas([...files]));
  assert.deepEqual(cfg.ficha, { table: 'clientes', column: 'cliente_id', columns: ['nombre', 'email', 'telefono'] });
  assert.deepEqual(cfg.columns.map((c) => `${c.from ?? ''}.${c.name}`), ['.created_at', 'ficha.nombre', 'ficha.email', 'ficha.telefono', '.clase', '.fecha', '.hora', '.notas']);
  assert.deepEqual(cfg.estado.values, ['pendiente', 'confirmada', 'cancelada']);
  // La IA ya escribió «admins manage clientes/reservas» (for all, sólo admin): otra política sería un duplicado.
  assert.equal([...plan.writes.keys()].some((p) => /_wyrd_roles_admin\.sql$/.test(p)), false);
});

test('la receta real de lead (`.insert(values)` + su política de admin) se registra y no recibe una segunda política', async () => {
  const { loadActivePatterns } = await import('./patternSync.js');
  const recipe = (await loadActivePatterns()).find((p) => p.id === 'nebu-public-form-safe').codeContext;
  const [sql, code] = recipe.split('// src/components/ContactForm.tsx');
  const files = project([['supabase/migrations/20261023100000_solicitudes.sql', sql], ['src/components/ContactForm.tsx', code]]);
  assert.deepEqual(collectForms(files), [{ id: 'lead-solicitudes', tipo: 'lead', tabla: 'solicitudes', campoCorreo: 'email', campoNombre: 'nombre' }]);
  const plan = planAdminPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, [{ title: 'Mensajes', page: 'src/pages/admin/Mensajes.tsx' }]);
  assert.match(plan.writes.get(ADMIN_FORMS_PATH), /"values": \[\s*"nuevo",\s*"revisada"\s*\]/);
  assert.equal([...plan.writes.keys()].some((p) => /_wyrd_roles_admin\.sql$/.test(p)), false);
});

test('sin panel automático: función sin SQL legible, panel propio del usuario sobre la tabla, o página con ese nombre que no es de Wyrd', () => {
  const noFn = project([['src/components/ReservaForm.tsx', RESERVA_FORM]]);
  assert.deepEqual(planAdminPanels(noFn, noFn, { now: NOW }).added, []);
  const own = project([
    ['supabase/migrations/20261021104610_pilates.sql', PILATES_SQL], ['src/components/ReservaForm.tsx', RESERVA_FORM],
    ['src/pages/admin/Agenda.tsx', "const { data } = await supabase.from('reservas').select('*');"],
  ]);
  assert.deepEqual(planAdminPanels(own, own, { now: NOW }).added, []);
  const taken = new Map([...lead(), ['src/pages/admin/Mensajes.tsx', 'export default function Mensajes() { return null; }']]);
  const plan = planAdminPanels(taken, taken, { now: NOW });
  assert.deepEqual(plan.added, []);
  assert.equal(plan.writes.has('src/pages/admin/Mensajes.tsx'), false, 'no se pisa');
});

test('personalizada: no se vuelve a escribir y queda marcada; una columna nueva aparece sola en forms.ts', () => {
  const files = lead();
  const built = apply(files, planAdminPanels(files, files, { now: NOW }));
  const custom = built.get('src/pages/admin/Mensajes.tsx').replace('max-w-6xl', 'max-w-4xl');
  const edited = new Map([...built, ['src/pages/admin/Mensajes.tsx', custom],
    ['supabase/migrations/20261023110000_empresa.sql', 'alter table public.contact_messages add column empresa text;']]);
  const plan = planAdminPanels(edited, built, { now: NOW });
  assert.equal(plan.writes.has('src/pages/admin/Mensajes.tsx'), false);
  assert.deepEqual(plan.customized, ['src/pages/admin/Mensajes.tsx']);
  assert.equal(JSON.parse(plan.writes.get(MANIFEST)).adminPanels['lead-contact_messages'].personalizada, true);
  // shortcut conocido: tableSchemas sólo lee create table; la columna de un alter no entra (ver publicFormGuard).
  const withCol = new Map([...edited, ['supabase/migrations/20261023100000_contacto.sql', LEAD_SQL.replace('mensaje text not null,', 'mensaje text not null,\n  empresa text,')]]);
  assert.match(planAdminPanels(withCol, built, { now: NOW }).writes.get(ADMIN_FORMS_PATH), /"label": "Empresa"/);
});

test('lint: si la IA lee la tabla del formulario a mano en la página de Wyrd, su cambio se descarta', () => {
  const files = lead();
  const built = apply(files, planAdminPanels(files, files, { now: NOW }));
  const hand = built.get('src/pages/admin/Mensajes.tsx').replace('export default', "const q = () => supabase.from('contact_messages').select('*');\nexport default");
  const edited = new Map([...built, ['src/pages/admin/Mensajes.tsx', hand]]);
  const plan = planAdminPanels(edited, built, { now: NOW });
  assert.deepEqual(plan.reverted, [{ page: 'src/pages/admin/Mensajes.tsx', table: 'contact_messages' }]);
  assert.equal(plan.writes.get('src/pages/admin/Mensajes.tsx'), built.get('src/pages/admin/Mensajes.tsx'));
});

test('formulario quitado: página sin personalizar se quita; personalizada se pregunta UNA vez; borrada por el dueño no vuelve', () => {
  const files = lead();
  const built = apply(files, planAdminPanels(files, files, { now: NOW }));
  const noForm = new Map([...built]);
  noForm.delete('src/components/ContactForm.tsx');
  const plan = planAdminPanels(noForm, built, { now: NOW });
  assert.deepEqual(plan.removed, ['src/pages/admin/Mensajes.tsx']);
  assert.deepEqual(JSON.parse(plan.writes.get(MANIFEST)).adminPanels, {});

  const custom = new Map([...noForm, ['src/pages/admin/Mensajes.tsx', built.get('src/pages/admin/Mensajes.tsx').replace('py-8', 'py-12')]]);
  const asked = planAdminPanels(custom, built, { now: NOW });
  assert.deepEqual(asked.removed, []);
  assert.deepEqual(asked.ask.map((q) => q.id), ['panel-page:src/pages/admin/Mensajes.tsx']);
  assert.deepEqual(planAdminPanels(apply(custom, asked), built, { now: NOW }).ask, [], 'no vuelve a preguntar');

  const gone = planAdminPanels(built, built, { now: NOW, deleted: ['src/pages/admin/Mensajes.tsx'] });
  const after = apply(built, gone);
  after.delete('src/pages/admin/Mensajes.tsx');
  assert.equal(JSON.parse(gone.writes.get(MANIFEST)).adminPanels['lead-contact_messages'].quitada, true);
  assert.equal(planAdminPanels(after, after, { now: NOW }).writes.has('src/pages/admin/Mensajes.tsx'), false);
});

test('la política no se duplica si la guardia ya escribió wyrd_admin_<tabla> en otra migración', () => {
  const files = new Map([...lead(), ['supabase/migrations/20261023100500_ai.sql',
    'create policy "wyrd_admin_contact_messages" on public.contact_messages for all to authenticated using (public.has_role(auth.uid(), \'admin\'));']]);
  const plan = planAdminPanels(files, files, { now: NOW });
  assert.equal([...plan.writes.keys()].some((p) => /_wyrd_roles_admin\.sql$/.test(p)), false);
});

test('inglés: título y etiquetas en inglés, valores de estado de la base sin traducir', () => {
  const files = new Map([...lead(), ['src/data/site.json', JSON.stringify({ name: 'Gallery', lang: 'en' })]]);
  const plan = planAdminPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, [{ title: 'Messages', page: 'src/pages/admin/Messages.tsx' }]);
  assert.match(plan.writes.get(ADMIN_FORMS_PATH), /"label": "Received"/);
  assert.match(plan.writes.get(ADMIN_FORMS_PATH), /"nuevo"/);
});

test('el sitio con su panel compila con el compilador real del preview, y App.tsx monta la página bajo la guardia de admin', async () => {
  const { materializeModules } = await import('../src/utils/moduleMaterialize.js');
  const { assembleApp } = await import('../src/utils/appAssembler.js');
  const { compileFiles } = await import('./compiler.js');
  const base = materializeModules(new Map(), MODULES, MANIFEST, { allowed: new Set(['auth', 'auth:admin-only']), init: true }).files;
  const files = new Map([...base, ['src/data/site.json', SITE],
    ['supabase/migrations/20261023100000_contacto.sql', LEAD_SQL],
    ['src/lib/supabase.ts', 'export const supabase: any = null;\n'],
    ['src/components/ContactForm.tsx', `import { supabase } from '@/lib/supabase';\nexport function ContactForm() { const send = async (v: any) => { ${LEAD_FORM} }; return <form onSubmit={() => void send({})} />; }\n`],
    ['src/pages/Index.tsx', "import { ContactForm } from '@/components/ContactForm';\nexport default function Index() { return <ContactForm />; }\n"],
    ['src/pages/NotFound.tsx', 'export default function NotFound() { return <p>404</p>; }\n'],
    ['src/main.tsx', "import ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')!).render(<App />);\n"],
  ]);
  const plan = planAdminPanels(files, files, { now: NOW, init: true });
  const built = apply(files, plan);
  assert.equal(JSON.parse(built.get(MANIFEST)).modules.accounts.mode, 'admin', 'sigue en solo-admin');
  const app = assembleApp(built, { accounts: true, routes: {} });
  const route = app.routes.find((r) => r.file === 'src/pages/admin/Mensajes.tsx');
  assert.equal(route.access, 'admin');
  assert.equal(route.route, '/admin/mensajes');
  built.set('src/App.tsx', app.code);
  const result = await compileFiles(Object.fromEntries(built));
  assert.equal(result.error, undefined, result.error);
});
