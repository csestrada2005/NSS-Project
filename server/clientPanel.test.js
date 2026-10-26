import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planClientPanels, CLIENT_FORMS_PATH, cancelFunctionSql } from '../src/utils/clientPanel.js';
import { planAdminPanels } from '../src/utils/adminPanel.js';
import { deriveClientSpec } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { MODULES } from '../src/services/modules/catalog.js';

// 2026-10-25 — panel de cliente automático (C1–C3, diseño de Samuel). Las piezas puras; el SQL real, en pgClientPanel.test.js.
const MANIFEST = 'src/modules/manifest.json';
const NOW = Date.UTC(2026, 9, 25, 12, 0, 0);
const PILATES_SQL = readFileSync(new URL('./fixtures/pilatesBrisaAiMigration.sql', import.meta.url), 'utf8');
const MIG = 'supabase/migrations/20261025100000_pilates.sql';
const RESERVA_FORM = "await supabase.rpc('crear_reserva', { p_nombre: n, p_email: e, p_telefono: t, p_clase: c, p_fecha: f, p_hora: h });";
const LEAD_SQL = `create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  nombre text not null, email text not null, mensaje text not null,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'contactado', 'cerrado'))
);`;
const SITE = JSON.stringify({ name: 'Pilates Brisa', lang: 'es' });

const manifest = (mode = 'clientes', extra = {}) => JSON.stringify({ version: 1, modules: { accounts: { version: '2.1.0', hash: 'x', sql: 'applied', mode } }, ...extra }, null, 2) + '\n';
const project = (entries = [], man = manifest('clientes', { clientPanels: {} })) =>
  new Map([[MANIFEST, man], ['src/data/site.json', SITE], [MIG, PILATES_SQL], ['src/components/ReservaForm.tsx', RESERVA_FORM], ...entries]);
const apply = (files, plan) => new Map([...files, ...plan.writes]);
const formsOf = (plan) => { const s = plan.writes.get(CLIENT_FORMS_PATH); return JSON.parse(s.slice(s.indexOf('= {') + 2, s.lastIndexOf(';'))); };

test('C1: Pilates en modalidad clientes → «Mis reservas» con módulo, forms.ts sin ficha ni ids, y la página sin leer tablas', () => {
  const files = project();
  const plan = planClientPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, [{ title: 'Mis reservas', page: 'src/pages/cliente/MisReservas.tsx' }]);
  const page = plan.writes.get('src/pages/cliente/MisReservas.tsx');
  assert.match(page, /<MisRegistros formulario="reserva-crear_reserva" \/>/);
  assert.match(page, /text-foreground/, 'usa los colores del tema del sitio');
  assert.doesNotMatch(page, /\.from\(/);
  const cfg = formsOf(plan)['reserva-crear_reserva'];
  assert.deepEqual(cfg.columns.map((c) => c.label), ['Recibido', 'Clase', 'Fecha', 'Hora', 'Notas']);
  assert.equal(cfg.empty, 'Aún no tienes reservas.');
  assert.deepEqual(cfg.estado.values, ['pendiente', 'confirmada', 'cancelada']);
  const man = JSON.parse(plan.writes.get(MANIFEST));
  assert.ok(man.modules['client-panel']);
  assert.equal(man.modules.accounts.mode, 'clientes');
  assert.equal(man.clientPanels['reserva-crear_reserva'].page, 'src/pages/cliente/MisReservas.tsx');
  for (const f of MODULES.find((m) => m.id === 'client-panel').files) assert.equal(plan.writes.get(f.path), f.content);
});

test('C2: la regla de cancelar sale del estado y de la fecha de la tabla, y la función comprueba la propiedad', () => {
  const files = project();
  const plan = planClientPanels(files, files, { now: NOW });
  const cfg = formsOf(plan)['reserva-crear_reserva'];
  assert.deepEqual(cfg.cancel, { fn: 'wyrd_cancelar_reservas', param: 'p_id', paramType: 'uuid', cancelled: 'cancelada', states: ['pendiente', 'confirmada'], dateColumn: 'fecha' });
  const path = [...plan.writes.keys()].find((p) => /_wyrd_roles_cliente_acciones\.sql$/.test(p));
  assert.ok(path, 'migración de la función');
  const sql = plan.writes.get(path);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = public, pg_temp/);
  assert.match(sql, /t\.cliente_id in \(select id from public\.clientes where user_id = auth\.uid\(\)\)/);
  assert.match(sql, /revoke all on function public\.wyrd_cancelar_reservas\(uuid\) from anon;/);
  assert.match(sql, /grant execute on function public\.wyrd_cancelar_reservas\(uuid\) to authenticated;/);
  assert.doesNotMatch(sql, /\bdrop\b/i, 'sin DROP: no pide la frase de borrado');
});

test('sin valor «cancelada» (o sin estado) no hay botón ni función', () => {
  const sql = PILATES_SQL.replace(/'pendiente',\s*'confirmada',\s*'cancelada'/, "'pendiente', 'confirmada'");
  assert.notEqual(sql, PILATES_SQL, 'el fixture cambió');
  const files = project();
  files.set(MIG, sql);
  const plan = planClientPanels(files, files, { now: NOW });
  assert.equal(formsOf(plan)['reserva-crear_reserva'].cancel, null);
  const acciones = [...plan.writes].filter(([p]) => /cliente_acciones/.test(p)).map(([, c]) => c).join('');
  assert.ok(!/wyrd_cancelar_/.test(acciones), 'sin cancelar no hay función de cancelar (queda la de vincular la cuenta)');
});

test('segunda pasada: no escribe nada (ni otra migración de la función)', () => {
  const files = project();
  const once = apply(files, planClientPanels(files, files, { now: NOW }));
  const again = planClientPanels(once, once, { now: NOW + 60_000 });
  assert.deepEqual([...again.writes.keys()], []);
});

test('modalidad solo-admin: no se instala el módulo ni se escribe nada; la primera construcción lo marca', () => {
  const adminOnly = project([], manifest('admin'));
  assert.equal(planClientPanels(adminOnly, adminOnly, { now: NOW }), null, 'sin la marca y fuera de la primera construcción: nada');
  const first = planClientPanels(adminOnly, adminOnly, { now: NOW, init: true });
  assert.deepEqual([...first.writes.keys()], [MANIFEST]);
  const man = JSON.parse(first.writes.get(MANIFEST));
  assert.deepEqual(man.clientPanels, {});
  assert.equal(man.modules['client-panel'], undefined);
  const marked = project([], first.writes.get(MANIFEST));
  assert.equal(planClientPanels(marked, marked, { now: NOW }), null, 'marcado y en solo-admin: sigue sin panel');
});

test('mundo C: el sitio pasa de solo-admin a clientes → el siguiente pedido arma el panel', () => {
  const marked = project([], manifest('admin', { clientPanels: {} }));
  const upgraded = new Map(marked);
  upgraded.set(MANIFEST, manifest('clientes', { clientPanels: {} }));
  const plan = planClientPanels(upgraded, upgraded, { now: NOW });
  assert.equal(plan.added.length, 1);
});

test('proyecto viejo (sin `clientPanels`): no se toca nada', () => {
  const old = project([], manifest('clientes'));
  assert.equal(planClientPanels(old, old, { now: NOW }), null);
});

test('un lead (sin cadena hacia auth.users) no tiene panel de cliente', () => {
  const files = new Map([[MANIFEST, manifest('clientes', { clientPanels: {} })], ['src/data/site.json', SITE], ['supabase/migrations/20261025100000_contacto.sql', LEAD_SQL],
    ['src/components/ContactForm.tsx', "await supabase.from('contact_messages').insert({ nombre: n, email: e, mensaje: m });"]]);
  const plan = planClientPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, []);
  assert.equal(plan.writes.get(CLIENT_FORMS_PATH), undefined);
});

test('si la IA ya escribió su propia página de cliente para la tabla, Wyrd no agrega la suya', () => {
  const files = project([['src/pages/cliente/Reservas.tsx', "export default function R() { supabase.from('reservas').select('*'); return null; }"]]);
  const plan = planClientPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, []);
});

// 2026-10-25 (check del panel de cliente): la IA escribió su propia «Mis reservas» y Wyrd se apartó; ahora la de Wyrd la sustituye.
const IA_PAGE = "export default function MisReservas() { supabase.from('reservas').select('*'); return null; }";
const iaProject = (entries) => {
  const original = project();
  return { original, files: new Map([...original, ...entries]) };
};

test('relevo: la página que la IA escribió en ESTE pedido, con el mismo nombre, se sustituye por la de Wyrd', () => {
  const { original, files } = iaProject([['src/pages/cliente/MisReservas.tsx', IA_PAGE]]);
  const plan = planClientPanels(files, original, { init: true, now: NOW });
  assert.equal(plan.added.length, 1);
  assert.match(plan.writes.get('src/pages/cliente/MisReservas.tsx'), /<MisRegistros formulario="reserva-crear_reserva" \/>/);
  assert.deepEqual(plan.taken, [{ page: 'src/pages/cliente/MisReservas.tsx', table: 'reservas', replaced: ['src/pages/cliente/MisReservas.tsx'] }]);
  assert.deepEqual(plan.removed, [], 'el mismo archivo se sobrescribe, no se borra');
  assert.ok(JSON.parse(plan.writes.get(MANIFEST)).modules['client-panel']);
});

test('relevo: con otro nombre, la página de la IA se quita y la de Wyrd entra', () => {
  const { original, files } = iaProject([['src/pages/cliente/Reservas.tsx', IA_PAGE]]);
  const plan = planClientPanels(files, original, { init: true, now: NOW });
  assert.deepEqual(plan.removed, ['src/pages/cliente/Reservas.tsx']);
  assert.equal(plan.taken[0].page, 'src/pages/cliente/MisReservas.tsx');
});

test('relevo: una página que ya estaba antes y no cambió (de otro pedido) se respeta', () => {
  const files = project([['src/pages/cliente/MisReservas.tsx', IA_PAGE]]);
  const plan = planClientPanels(files, files, { now: NOW });
  assert.deepEqual(plan.added, []);
  assert.deepEqual(plan.taken, []);
  assert.deepEqual(plan.removed, []);
});

// 2026-10-26 (check conjunto): la IA escribió /admin/reservas con `clases(...)` y `clientes.nombre`, que no existen; el relevo llega al admin.
const adminSetup = (extra) => {
  const original = project([], manifest('clientes', { adminPanels: {} }));
  return { original, files: new Map([...original, ...extra]) };
};

test('relevo en ADMIN: la página de admin que la IA escribió en este pedido se sustituye por la de Wyrd', () => {
  const { original, files } = adminSetup([['src/pages/admin/Reservas.tsx', "export default function A() { supabase.from('reservas').select('*, clases(nombre)'); return null; }"]]);
  const plan = planAdminPanels(files, original, { init: true, now: NOW });
  assert.equal(plan.added.length, 1);
  assert.equal(plan.taken.length, 1);
  assert.equal(plan.taken[0].table, 'reservas');
  assert.match(plan.writes.get(plan.taken[0].page), /AdminTable/);
});

test('relevo en ADMIN: un Dashboard que sólo CUENTA filas (head: true) no es un panel y no se quita', () => {
  const dash = "export default function D() { supabase.from('reservas').select('id', { count: 'exact', head: true }); return null; }";
  const { original, files } = adminSetup([['src/pages/admin/Dashboard.tsx', dash], ['src/pages/admin/Reservas.tsx', "export default function A() { supabase.from('reservas').select('*'); return null; }"]]);
  const plan = planAdminPanels(files, original, { init: true, now: NOW });
  assert.equal(plan.taken.length, 1);
  assert.equal(plan.removed.includes('src/pages/admin/Dashboard.tsx'), false);
  const only = adminSetup([['src/pages/admin/Dashboard.tsx', dash]]);
  assert.equal(planAdminPanels(only.files, only.original, { init: true, now: NOW }).added.length, 1, 'con sólo el conteo, el panel de Wyrd sí entra');
});

test('C3: una página personalizada no se reescribe; una que lee la tabla a mano se descarta', () => {
  const files = project();
  const once = apply(files, planClientPanels(files, files, { now: NOW }));
  const page = 'src/pages/cliente/MisReservas.tsx';
  const styled = new Map(once).set(page, once.get(page).replace('max-w-4xl', 'max-w-2xl'));
  const p1 = planClientPanels(styled, styled, { now: NOW + 1000 });
  assert.deepEqual(p1.customized, [page]);
  assert.equal(p1.writes.get(page), undefined, 'la personalizada no se reescribe');
  assert.equal(JSON.parse(p1.writes.get(MANIFEST)).clientPanels['reserva-crear_reserva'].personalizada, true);

  const hand = new Map(once).set(page, once.get(page) + "\nconst x = supabase.from('reservas').select('*');");
  const p2 = planClientPanels(hand, once, { now: NOW + 1000 });
  assert.deepEqual(p2.reverted, [{ page, table: 'reservas' }]);
  assert.doesNotMatch(p2.writes.get(page), /\.from\(/);
});

test('el formulario desaparece: la página sin personalizar se quita', () => {
  const files = project();
  const once = apply(files, planClientPanels(files, files, { now: NOW }));
  const gone = new Map(once);
  gone.delete('src/components/ReservaForm.tsx');
  const plan = planClientPanels(gone, once, { now: NOW + 1000 });
  assert.deepEqual(plan.removed, ['src/pages/cliente/MisReservas.tsx']);
});

test('columnas internas: se ocultan de la pantalla y se avisan', () => {
  const files = project();
  files.set(MIG, PILATES_SQL.replace(/(create table[^;]*?public\.reservas\s*\()/i, '$1\n  notas_internas text,'));
  assert.match(files.get(MIG), /notas_internas/, 'el fixture cambió');
  const plan = planClientPanels(files, files, { now: NOW });
  assert.deepEqual(plan.live[0].internal, ['notas_internas']);
  assert.ok(!formsOf(plan)['reserva-crear_reserva'].columns.some((c) => c.name === 'notas_internas'));
});

test('las políticas de filas propias salen de forms.ts: la tabla del panel entra a deriveClientSpec', () => {
  const files = project();
  const all = apply(files, planClientPanels(files, files, { now: NOW }));
  const schemas = tableSchemas([...all].filter(([p]) => /^supabase\/migrations\//.test(p)));
  const derived = deriveClientSpec(all, schemas);
  assert.deepEqual(Object.keys(derived.spec.tablas), ['reservas']);
  assert.deepEqual(derived.ask, []);
});

test('el panel de admin y el de cliente conviven: cada uno escribe lo suyo y no se pisan', () => {
  const files = project([], manifest('clientes', { adminPanels: {}, clientPanels: {} }));
  const a = apply(files, planAdminPanels(files, files, { now: NOW }));
  const c = planClientPanels(a, a, { now: NOW + 1000 });
  assert.equal(c.added.length, 1);
  const both = apply(a, c);
  const man = JSON.parse(both.get(MANIFEST));
  assert.ok(man.modules['admin-panel'] && man.modules['client-panel'] && man.adminPanels && man.clientPanels);
  assert.deepEqual([...planAdminPanels(both, both, { now: NOW + 2000 }).writes.keys()], []);
  assert.deepEqual([...planClientPanels(both, both, { now: NOW + 2000 }).writes.keys()], []);
});

test('cancelFunctionSql: sin columna de fecha no pregunta por la fecha, y nunca mete comillas sin escapar', () => {
  const cfg = { lang: 'es', table: 'citas', key: 'id', estado: { column: 'estado' }, cancel: { fn: 'wyrd_cancelar_citas', param: 'p_id', paramType: 'uuid', cancelled: "can'celada", states: ['abierta'], dateColumn: null } };
  const sql = cancelFunctionSql(cfg, { kind: 'direct', column: 'user_id' });
  assert.doesNotMatch(sql, /v_fecha/);
  assert.match(sql, /t\.user_id = auth\.uid\(\)/);
  assert.match(sql, /'can''celada'/);
});
