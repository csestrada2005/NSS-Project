import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transformSync } from 'esbuild';
import { planRole, applyRoleZone } from '../src/utils/roleRequest.js';
import { readRolePanels, ROLE_PANELS_PATH, rolePagePath } from '../src/utils/rolePanel.js';
import { assembleApp, roleSegment } from '../src/utils/appAssembler.js';
import { ACCOUNTS_MODULE } from '../src/services/modules/accounts.js';
import { ROLE_PANEL_MODULE } from '../src/services/modules/rolePanel.js';

// 2026-10-26 — roles fase 2, entrega 5c: la zona del rol (página, módulo, manifiesto, ruta bajo guardia, login por rol).
// Flujo (decisión de Samuel tras el check): 1) se propone el rol (sólo la migración), 2) se aplica, 3) ENTONCES se crea la zona.
const APP = `
create table public.clientes (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), nombre text, telefono text);
create table public.reservas (id uuid primary key default gen_random_uuid(), cliente_id uuid references public.clientes(id), fecha text, estado text default 'pendiente');
create table public.pagos (id uuid primary key default gen_random_uuid(), monto numeric, creado_en timestamptz default now());
`;
const MANIFEST = JSON.stringify({ version: 1, modules: { accounts: { version: '2.2.0', hash: 'x', sql: 'applied', mode: 'clientes' } } }, null, 2);
const PAGE = 'export default function P() { return null; }';
const base = () => new Map([
  ['supabase/migrations/20261021000000_app.sql', APP],
  ['src/modules/manifest.json', MANIFEST],
  ['src/pages/Index.tsx', PAGE],
  ['src/pages/NotFound.tsx', PAGE],
]);
const RECEPCION = {
  rol: 'recepcion', nombre: 'Recepción',
  tablas: { reservas: ['leer_todas'], clientes: ['leer_todas'], pagos: [] },
  acciones: {
    reservas: [{ tipo: 'cambiar_estado', columna: 'estado', valores: ['confirmada', 'cancelada'] }, { tipo: 'editar_campos', columnas: ['fecha'] }],
    clientes: [{ tipo: 'crear', columnas: ['nombre', 'telefono'] }],
  },
};
const propose = (spec, files = base()) => { const p = planRole(spec, files); assert.equal(p.ok, true, JSON.stringify(p.errors)); return p; };
const withProposal = (files, p) => new Map([...files, ...p.writes]);
/** Propone, "aplica" (la migración ya no está pendiente) y crea la zona: devuelve el proyecto resultante. */
const zoned = (files, p) => {
  const proposed = withProposal(files, p);
  const z = applyRoleZone(p.spec.rol, proposed, []);
  assert.equal(z.kind, 'ok');
  return new Map([...proposed, ...z.writes]);
};
const manifestOf = (files) => JSON.parse(files.get('src/modules/manifest.json'));

test('al proponer el rol sólo se escribe la migración y la nota de «zona pendiente»: ni página, ni módulo, ni ruta', () => {
  const p = propose(RECEPCION);
  assert.deepEqual([...p.writes.keys()].sort(), ['src/modules/manifest.json', p.path].sort());
  const m = manifestOf(withProposal(base(), p));
  assert.equal(m.rolesPending.recepcion.path, p.path);
  assert.equal(m.rolesPending.recepcion.spec.rol, 'recepcion');
  assert.equal(m.rolePanels, undefined);
  assert.equal(m.modules['role-panel'], undefined);
  assert.equal(m.modules.accounts.mode, 'clientes', 'no toca la modalidad de las cuentas');
  const app = assembleApp(withProposal(base(), p), { accounts: true, routes: {} }).code;
  assert.ok(!/Zone_recepcion|PanelLayout/.test(app), 'todavía no hay ruta');
});

test('la zona NO se crea mientras la migración siga pendiente; se crea cuando ya se aplicó; sin rol pendiente no hay nada', () => {
  const p = propose(RECEPCION);
  const proposed = withProposal(base(), p);
  assert.deepEqual(applyRoleZone('recepcion', proposed, [p.path]), { kind: 'waiting', nombre: 'Recepción', route: '/recepcion' });
  assert.equal(applyRoleZone('recepcion', proposed, ['supabase/migrations/otra.sql']).kind, 'ok');
  assert.deepEqual(applyRoleZone('contador', proposed, []), { kind: 'none' });
  assert.deepEqual(applyRoleZone('recepcion', base(), []), { kind: 'none' });
  // la migración borrada del proyecto tampoco cuenta como aplicada
  const noFile = new Map(proposed);
  noFile.delete(p.path);
  assert.equal(applyRoleZone('recepcion', noFile, []).kind, 'waiting');
});

test('ya aplicada: página, módulo, roles.ts, manifiesto y App.tsx en una pasada, y el rol deja de estar pendiente', () => {
  const p = propose(RECEPCION);
  const z = applyRoleZone('recepcion', withProposal(base(), p), []);
  assert.equal(z.kind, 'ok');
  assert.deepEqual([...z.writes.keys()].sort(), [
    'src/App.tsx', 'src/modules/manifest.json', 'src/modules/role-panel/RoleTable.tsx', 'src/modules/role-panel/roles.ts',
    'src/modules/role-panel/useRoleTable.ts', 'src/pages/roles/Recepcion.tsx',
  ].sort());
  assert.equal(z.route, '/recepcion');
  const manifest = JSON.parse(z.writes.get('src/modules/manifest.json'));
  assert.deepEqual(manifest.rolePanels, { recepcion: { nombre: 'Recepción', page: 'src/pages/roles/Recepcion.tsx' } });
  assert.equal(manifest.rolesPending, undefined, 'ya no espera');
  assert.equal(manifest.modules['role-panel'].version, ROLE_PANEL_MODULE.version);
  assert.equal(manifest.modules.accounts.mode, 'clientes');
  const app = z.writes.get('src/App.tsx');
  assert.match(app, /<RequireRole allow=\{\['recepcion'\]\} \/>/, 'guardia del rol, no del admin');
  assert.match(app, /<Route path="\/recepcion" element=\{<Zone_recepcion \/>\} \/>/);
  assert.match(app, /import \{ PanelLayout \}/);
  assert.match(z.writes.get('src/pages/roles/Recepcion.tsx'), /<RolePanelPage rol="recepcion" \/>/);
});

test('roles.ts lleva SÓLO lo que el rol puede: las acciones declaradas, sin tablas sin acceso ni columnas internas', () => {
  const panels = readRolePanels(zoned(base(), propose(RECEPCION)));
  const r = panels.recepcion.tablas.reservas;
  assert.deepEqual(Object.keys(panels.recepcion.tablas).sort(), ['clientes', 'reservas'], 'pagos (lista vacía) no está');
  assert.deepEqual(r.estado, { column: 'estado', label: 'Estado', values: ['confirmada', 'cancelada'] });
  assert.deepEqual(r.editar.map((f) => f.name), ['fecha']);
  assert.equal(r.crear, null);
  assert.equal(r.borrar, false);
  assert.equal(r.read, 'todas');
  assert.equal(r.key, 'id');
  assert.ok(!r.columns.some((c) => ['id', 'cliente_id'].includes(c.name)), 'ni la llave ni el vínculo a otra tabla');
  const c = panels.recepcion.tablas.clientes;
  assert.deepEqual([c.crear.map((f) => f.name), c.editar, c.estado, c.borrar], [['nombre', 'telefono'], null, null, false]);
  assert.ok(!c.columns.some((x) => x.name === 'user_id'), 'la columna que lleva al usuario no se muestra');
});

test('un segundo rol se suma sin perder el primero, y el módulo no se reescribe; el nombre del rol da igual', () => {
  const first = zoned(base(), propose(RECEPCION));
  const sub = propose({ rol: 'sub_admin', nombre: 'Sub admin', tablas: { '*': ['leer_todas'] }, acciones: { '*': [{ tipo: 'borrar' }] } }, first);
  assert.equal(sub.route, '/sub-admin');
  assert.equal(roleSegment('sub_admin'), 'sub-admin');
  const subZone = applyRoleZone('sub_admin', withProposal(first, sub), []);
  assert.equal(subZone.kind, 'ok');
  assert.ok(![...subZone.writes.keys()].some((k) => /RoleTable|useRoleTable/.test(k)), 'el módulo ya está instalado');
  const both = new Map([...withProposal(first, sub), ...subZone.writes]);
  assert.deepEqual(Object.keys(readRolePanels(both)).sort(), ['recepcion', 'sub_admin']);
  const app = assembleApp(both, { accounts: true, routes: {} }).code;
  assert.match(app, /allow=\{\['recepcion'\]\}/);
  assert.match(app, /allow=\{\['sub_admin'\]\}/);
  assert.match(app, /path="\/sub-admin"/);
});

test('dos roles pendientes a la vez: crear la zona de uno no borra la espera del otro', () => {
  const a = propose(RECEPCION);
  const filesA = withProposal(base(), a);
  const b = propose({ rol: 'contador', nombre: 'Contador', tablas: { pagos: ['leer_todas'] } }, filesA);
  const both = withProposal(filesA, b);
  assert.deepEqual(Object.keys(manifestOf(both).rolesPending).sort(), ['contador', 'recepcion']);
  const z = applyRoleZone('recepcion', both, [b.path]);
  assert.equal(z.kind, 'ok');
  const after = new Map([...both, ...z.writes]);
  assert.deepEqual(Object.keys(manifestOf(after).rolesPending), ['contador']);
  assert.equal(applyRoleZone('contador', after, [b.path]).kind, 'waiting');
});

test('una ruta tomada por una página del sitio se avisa AL PROPONER (antes de aplicar nada); sin cuentas no hay zona', () => {
  const files = base();
  files.set('src/pages/Recepcion.tsx', PAGE);
  const p = planRole(RECEPCION, files);
  assert.equal(p.ok, false);
  assert.deepEqual(p.errors, [{ code: 'route_taken', detail: '/recepcion' }]);
  const noAccounts = base();
  noAccounts.set('src/modules/manifest.json', JSON.stringify({ version: 1, modules: {} }));
  assert.deepEqual(planRole(RECEPCION, noAccounts).errors, [{ code: 'no_accounts', detail: '/recepcion' }]);
  // y si la página aparece entre la propuesta y la aplicación, no se pisa: se dice
  const p2 = propose(RECEPCION);
  const late = withProposal(base(), p2);
  late.set('src/pages/Recepcion.tsx', PAGE);
  assert.deepEqual(applyRoleZone('recepcion', late, []), { kind: 'error', code: 'route_taken', route: '/recepcion' });
});

test('la página de un rol que el dueño ya personalizó no se pisa', () => {
  const files = zoned(base(), propose(RECEPCION));
  files.set(rolePagePath('recepcion'), '// personalizada\nexport default function Z() { return null; }');
  const again = propose({ ...RECEPCION, nombre: 'Recepción 2' }, files);
  const z = applyRoleZone('recepcion', withProposal(files, again), []);
  assert.equal(z.kind, 'ok');
  assert.ok(!z.writes.has(rolePagePath('recepcion')));
  assert.equal(readRolePanels(new Map([...files, ...z.writes])).recepcion.nombre, 'Recepción 2');
});

test('el código que se escribe compila (esbuild) y el módulo NUNCA escribe una tabla: sólo llama a las funciones del rol', () => {
  const all = zoned(base(), propose(RECEPCION));
  for (const path of [...all.keys()].filter((k) => /^src\/(App|modules\/role-panel\/|pages\/roles\/)/.test(k))) {
    const loader = path.endsWith('.tsx') ? 'tsx' : 'ts';
    assert.doesNotThrow(() => transformSync(all.get(path), { loader }), path);
  }
  for (const f of ROLE_PANEL_MODULE.files) {
    assert.ok(!/\.(insert|update|upsert|delete)\s*\(/.test(f.content), `${f.path}: escribe una tabla`);
    assert.ok(!/service_role|createClient|apikey/i.test(f.content), `${f.path}: llaves`);
    assert.ok(!/window\.(confirm|alert|prompt)/.test(f.content), `${f.path}: diálogos del navegador`);
  }
  assert.match(ROLE_PANEL_MODULE.files[0].content, /client\.rpc\('wyrd_' \+ rol \+ '_' \+ cfg\.table \+ '_' \+ tipo, args\)/);
});

test('el login lleva a quien tiene un rol del dueño a la MISMA ruta que arma el ensamblador', () => {
  const login = ACCOUNTS_MODULE.files.find((f) => f.path.endsWith('LoginPage.tsx')).content;
  assert.match(login, /roles\.length > 0 \? '\/' \+ roles\[0\]\.replace\(\/_\/g, '-'\) : '\/'/);
  assert.match(login, /roles\.includes\('admin'\) \? '\/admin' : roles\.includes\('cliente'\) \? '\/cliente'/, 'admin y cliente siguen igual');
  assert.equal('/' + 'sub_admin'.replace(/_/g, '-'), '/' + roleSegment('sub_admin'));
  assert.equal(ACCOUNTS_MODULE.version, '2.2.0');
  assert.deepEqual(ACCOUNTS_MODULE.sql.map((s) => s.since), ['1.0.0', '2.0.0', '2.1.0'], 'sin SQL nuevo');
});

test('sin cuentas o sin zonas el ensamblador no cambia nada (proyectos de antes)', () => {
  const files = base();
  const before = assembleApp(files, { accounts: true, routes: {} }).code;
  assert.ok(!/Zone_recepcion|PanelLayout/.test(before));
  const withZone = zoned(files, propose(RECEPCION));
  assert.ok(!/Zone_recepcion/.test(assembleApp(withZone, { accounts: false, routes: {} }).code), 'sin cuentas la zona no se monta');
  // una zona cuyo archivo falta (o no tiene export default) queda fuera
  const broken = new Map(withZone);
  broken.delete(rolePagePath('recepcion'));
  assert.ok(!/Zone_recepcion/.test(assembleApp(broken, { accounts: true, routes: {} }).code));
  assert.ok(ROLE_PANELS_PATH.startsWith('src/modules/role-panel/'));
});

test('al crear la zona de un rol, el menú recibe UN «Acceso» a /login (y no uno a /recepcion); si ya hay uno, no se repite', () => {
  const header = "const navLinks = [\n  { label: 'Inicio', to: '/' },\n];\nexport function Header() { return <header><nav /></header>; }\n";
  const files = base();
  files.set('src/components/layout/Header.tsx', header);
  const p = propose(RECEPCION, files);
  const z = applyRoleZone('recepcion', withProposal(files, p), []);
  assert.equal(z.kind, 'ok');
  const h = z.writes.get('src/components/layout/Header.tsx');
  assert.match(h, /\{ label: 'Acceso', to: '\/login' \}/);
  assert.doesNotMatch(h, /\/recepcion/);
  const second = propose({ rol: 'contador', nombre: 'Contador', tablas: { pagos: ['leer_todas'] } }, new Map([...withProposal(files, p), ...z.writes]));
  const z2 = applyRoleZone('contador', new Map([...withProposal(files, p), ...z.writes, ...second.writes]), []);
  assert.equal(z2.kind, 'ok');
  assert.ok(!z2.writes.has('src/components/layout/Header.tsx'), 'el segundo rol no agrega otro enlace');
});
