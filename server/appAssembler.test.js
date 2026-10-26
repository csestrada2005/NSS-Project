import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleApp, findBrokenLinks, repairLinks, routeSegment, pageTitle, pageRouteFor } from '../src/utils/appAssembler.js';
import { MODULES, MODULE_MANIFEST_PATH } from '../src/services/modules/catalog.js';
import { materializeModules } from '../src/utils/moduleMaterialize.js';
import { compileFiles } from './compiler.js';

const page = (name) => `const ${name} = () => <main>${name}</main>;\nexport default ${name};\n`;
const base = (extra = {}) => new Map(Object.entries({
  'src/main.tsx': "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')).render(<App />);\n",
  'src/components/layout/Layout.tsx': "import { Outlet } from 'react-router-dom';\nexport default function Layout() { return <div><Outlet /></div>; }\n",
  'src/pages/Index.tsx': page('Index'),
  'src/pages/NotFound.tsx': page('NotFound'),
  ...extra,
}));

test('rutas desde los nombres de archivo', () => {
  assert.equal(routeSegment('SobreNosotros'), 'sobre-nosotros');
  assert.equal(routeSegment('Reseñas'), 'resenas');
  assert.equal(routeSegment('FAQ'), 'faq');
  assert.equal(pageTitle('src/pages/SobreNosotros.tsx'), 'Sobre Nosotros');
});

test('sitio sin cuentas: Index en /, resto con lazy, 404 al final, sin proveedores ni guardias', () => {
  const files = base({ 'src/pages/Servicios.tsx': page('Servicios'), 'src/pages/SobreNosotros.tsx': page('SobreNosotros') });
  const { code, routes, skipped } = assembleApp(files, { accounts: false });
  assert.deepEqual(routes.map((r) => r.route), ['/', '/servicios', '/sobre-nosotros']);
  assert.deepEqual(skipped, []);
  assert.match(code, /import Index from '\.\/pages\/Index';/);
  assert.match(code, /const PageServicios = lazy\(\(\) => import\('\.\/pages\/Servicios'\)\);/);
  assert.doesNotMatch(code, /AuthProvider|RequireRole|login/);
  assert.ok(code.indexOf('path="sobre-nosotros"') < code.indexOf('path="*"'), '404 al final');
  assert.equal((code.match(/<Route index /g) ?? []).length, 1);
});

test('página sin export default o con ruta repetida: no entra, y se dice por qué', () => {
  const files = base({
    'src/pages/Rota.tsx': 'export const Rota = () => <p>x</p>;\n',
    'src/pages/Guias.tsx': page('Guias'),
    'src/pages/guias.tsx': page('guias'),
  });
  const { routes, skipped } = assembleApp(files, { accounts: false });
  assert.deepEqual(routes.map((r) => r.route).sort(), ['/', '/guias']);
  assert.deepEqual(skipped.map((s) => s.reason).sort(), ['ruta-repetida', 'sin-export-default']);
});

test('con cuentas: AuthProvider, /login y /reset-password públicos, paneles bajo su guardia y fuera del Layout', () => {
  const files = base({
    'src/pages/Login.tsx': page('Login'),
    'src/components/admin/AdminLayout.tsx': "import { Outlet } from 'react-router-dom';\nexport function AdminLayout() { return <div><Outlet /></div>; }\n",
    'src/pages/admin/AdminDashboard.tsx': page('AdminDashboard'),
    'src/pages/admin/AdminClientes.tsx': page('AdminClientes'),
    'src/pages/cliente/MisCitas.tsx': page('MisCitas'),
  });
  const { code, routes, skipped } = assembleApp(files, { accounts: true });
  assert.deepEqual(skipped, [{ file: 'src/pages/Login.tsx', reason: 'ruta-repetida' }]); // /login es del módulo
  assert.match(code, /<AuthProvider>/);
  assert.match(code, /path="login" element=\{<LoginPage \/>\}/);
  assert.match(code, /path="reset-password"/);
  assert.match(code, /<RequireRole allow=\{\['admin'\]\} \/>/);
  assert.match(code, /<RequireRole allow=\{\['cliente'\]\} \/>/);
  assert.match(code, /<Route element=\{<AdminLayout \/>\}>/);   // el layout del panel envuelve sus rutas (sin path propio)
  assert.match(code, /path="\/cliente\/mis-citas"/);            // sin layout propio: rutas absolutas bajo la guardia
  assert.match(code, /path="\/admin\/clientes"/);
  assert.ok(routes.some((r) => r.route === '/admin/clientes'));
  // Los paneles se declaran DESPUÉS de cerrar el Layout público.
  assert.ok(code.indexOf('</Route>') < code.indexOf('<RequireRole'));
});

test('páginas de panel sin el módulo de cuentas: NO se montan (nunca sin guardia)', () => {
  const files = base({ 'src/pages/admin/AdminDashboard.tsx': page('AdminDashboard') });
  const { code, skipped } = assembleApp(files, { accounts: false });
  assert.doesNotMatch(code, /AdminDashboard|\/admin/);
  assert.deepEqual(skipped, [{ file: 'src/pages/admin/AdminDashboard.tsx', reason: 'panel-sin-cuentas' }]);
});

test('el App.tsx armado compila con el compilador real (con y sin cuentas)', async () => {
  const plain = base({ 'src/pages/Servicios.tsx': page('Servicios') });
  plain.set('src/App.tsx', assembleApp(plain, { accounts: false }).code);
  let r = await compileFiles(Object.fromEntries(plain));
  assert.equal(r.error, undefined, r.error);

  const withAccounts = materializeModules(base({ 'src/pages/admin/AdminDashboard.tsx': page('AdminDashboard') }), MODULES, MODULE_MANIFEST_PATH,
    { allowed: new Set(['auth']), init: true }).files;
  withAccounts.set('src/lib/supabase.ts', 'export const supabase: any = null;\n');
  withAccounts.set('src/App.tsx', assembleApp(withAccounts, { accounts: true }).code);
  r = await compileFiles(Object.fromEntries(withAccounts));
  assert.equal(r.error, undefined, r.error);
});

const HEADER = `export default function Header() {
  return (
    <nav>
      <ul>
        <li><Link to="/" className="x">Inicio</Link></li>
        <li><Link to="/servicios" className="x">Servicios</Link></li>
        <li><Link to="/guias" className="x">Guías</Link></li>
        <li><a href="/#panes">Panes</a></li>
        <li><a href="https://instagram.com/x">IG</a></li>
        <li><a href="/menu.pdf">Menú</a></li>
        <li><Link to="/aboutus">Nosotros</Link></li>
      </ul>
    </nav>
  );
}`;
const FOOTER = `const links = [
  { label: 'Servicios', href: '/servicios' },
  { label: 'Guías', href: '/guias' },
  { label: 'Contacto', href: '#contacto' },
];
export default function Footer() { return <footer>{links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}</footer>; }`;

test('enlaces rotos del menú y el pie: se detectan; anclas, externos y archivos nunca', () => {
  const files = base({ 'src/components/layout/Header.tsx': HEADER, 'src/components/layout/Footer.tsx': FOOTER,
    'src/pages/Servicios.tsx': page('Servicios'), 'src/pages/AboutUs.tsx': page('AboutUs') });
  const { routes } = assembleApp(files, { accounts: false });
  const broken = findBrokenLinks(files, routes);
  assert.deepEqual(broken.map((b) => `${b.file.split('/').pop()}:${b.target}:${b.fix}`).sort(), [
    'Footer.tsx:/guias:null', 'Header.tsx:/aboutus:/about-us', 'Header.tsx:/guias:null',
  ]);
});

test('reparar SIN páginas fallidas: nada se borra; la misma ruta con otra grafía se conecta y lo demás se reporta', () => {
  const files = base({ 'src/components/layout/Header.tsx': HEADER, 'src/components/layout/Footer.tsx': FOOTER,
    'src/pages/Servicios.tsx': page('Servicios'), 'src/pages/AboutUs.tsx': page('AboutUs') });
  const { routes } = assembleApp(files, { accounts: false });
  const r = repairLinks(files, routes);
  const header = r.files.get('src/components/layout/Header.tsx');
  assert.deepEqual(r.removed, []);                                         // sin página fallida, NUNCA se borra
  assert.ok(header.includes('<li><Link to="/about-us">Nosotros</Link></li>'));  // "/aboutus" se conecta con "/about-us"
  assert.ok(header.includes('to="/guias"'));                                    // sigue ahí: no hay página fallida
  assert.equal(r.files.has('src/components/layout/Footer.tsx'), false);     // el pie ni se tocó
  assert.deepEqual(r.fixed, ['/aboutus → /about-us']);
  assert.deepEqual(r.unresolved.map((u) => `${u.file.split('/').pop()}:${u.target}`).sort(), ['Footer.tsx:/guias', 'Header.tsx:/guias']);
});

test('reparar CON una página fallida: sólo se quitan los enlaces a ESA ruta (su <li> y su objeto); anclas, externos y archivos se quedan', () => {
  const files = base({ 'src/components/layout/Header.tsx': HEADER, 'src/components/layout/Footer.tsx': FOOTER,
    'src/pages/Servicios.tsx': page('Servicios'), 'src/pages/AboutUs.tsx': page('AboutUs') });
  const { routes } = assembleApp(files, { accounts: false });
  const r = repairLinks(files, routes, ['/guias']);
  const header = r.files.get('src/components/layout/Header.tsx');
  const footer = r.files.get('src/components/layout/Footer.tsx');
  assert.doesNotMatch(header, /guias|Guías/);
  for (const keep of ['to="/"', '/servicios', '/#panes', 'https://instagram.com/x', '/menu.pdf', '/about-us']) assert.ok(header.includes(keep), keep);
  assert.doesNotMatch(footer, /guias/);
  assert.ok(footer.includes("href: '/servicios'"));
  assert.match(footer, /href: '#contacto'/);
  assert.deepEqual(r.removed.sort(), ['/guias', '/guias']);
  assert.deepEqual(r.unresolved, []);
  assert.deepEqual(findBrokenLinks(new Map([...files, ...r.files]), routes), []);
});

// Caso A del check (2026-10-20): la IA llamó NosotrosPage.tsx / ContactoPage.tsx y el menú dice /nosotros y /contacto.
const NAV_A = `export default function Header() {
  return (<nav><ul>
    <li><Link to="/">Inicio</Link></li>
    <li><Link to="/nosotros">Nosotros</Link></li>
    <li><Link to="/contacto">Contacto</Link></li>
  </ul></nav>);
}`;

test('caso A con la ruta declarada por el plan: las páginas viven en /nosotros y /contacto y el menú no pierde nada', () => {
  const files = base({ 'src/components/layout/Header.tsx': NAV_A,
    'src/pages/NosotrosPage.tsx': page('NosotrosPage'), 'src/pages/ContactoPage.tsx': page('ContactoPage') });
  const declared = { 'src/pages/NosotrosPage.tsx': '/nosotros', 'src/pages/ContactoPage.tsx': '/contacto' };
  const { routes } = assembleApp(files, { accounts: false, routes: declared });
  assert.deepEqual(routes.map((r) => r.route), ['/', '/contacto', '/nosotros']);
  const r = repairLinks(files, routes);
  assert.deepEqual([r.removed, r.fixed, r.unresolved, [...r.files.keys()]], [[], [], [], []]);
});

test('caso A sin ruta declarada: respaldo por el nombre del archivo SIN el sufijo Page, y el menú tampoco pierde nada', () => {
  const files = base({ 'src/components/layout/Header.tsx': NAV_A,
    'src/pages/NosotrosPage.tsx': page('NosotrosPage'), 'src/pages/ContactoPage.tsx': page('ContactoPage') });
  const { routes } = assembleApp(files, { accounts: false });
  assert.deepEqual(routes.map((r) => r.route), ['/', '/contacto', '/nosotros']);
  const r = repairLinks(files, routes);
  assert.deepEqual([r.removed, r.fixed, r.unresolved], [[], [], []]);
});

test('ruta declarada: inválida o repetida cae al respaldo; con enlace desalineado se conecta, no se borra', () => {
  const files = base({ 'src/pages/Servicios.tsx': page('Servicios'), 'src/pages/Tarifas.tsx': page('Tarifas'), 'src/pages/Otra.tsx': page('Otra') });
  const declared = { 'src/pages/Servicios.tsx': '/servicios', 'src/pages/Tarifas.tsx': '/servicios', 'src/pages/Otra.tsx': 'Otra Página!' };
  const { routes } = assembleApp(files, { accounts: false, routes: declared });
  assert.deepEqual(routes.map((r) => r.route).sort(), ['/', '/otra', '/servicios', '/tarifas']);
  assert.equal(pageRouteFor('src/pages/Zeta.tsx', { 'src/pages/Zeta.tsx': '/zeta-uno' }), '/zeta-uno');
  assert.equal(pageRouteFor('src/pages/ZetaPage.tsx'), '/zeta');
});

// --- Cableado (2026-10-20) -------------------------------------------------
import { dropConfigSteps } from '../src/utils/configStepGuard.js';
import { resolveAnswers } from '../src/utils/questionQueue.js';
import { derivePageEntries } from '../src/utils/projectRoutes.js';

test('en un proyecto de Wyrd el plan no puede escribir src/App.tsx; en uno viejo sí', () => {
  const steps = [{ order: 1, file_path: 'src/App.tsx', requires_steps: [] }, { order: 2, file_path: 'src/pages/Guias.tsx', requires_steps: [1] }];
  const wyrd = dropConfigSteps(steps, 'agrega una página', { wyrdApp: true });
  assert.deepEqual(wyrd.dropped, ['src/App.tsx']);
  assert.deepEqual(wyrd.steps[0].requires_steps, []);
  assert.deepEqual(dropConfigSteps(steps, 'agrega una página', { wyrdApp: false }).dropped, []);
});

test('cola de preguntas: "sí" contesta la de páginas caídas; "no" la saca; con el carrito en cola se distingue por la palabra', () => {
  const pages = { id: 'pages:src/pages/Guias.tsx', text: 'La página Guías no se pudo generar. ¿La intento otra vez?', action: 'x', short: 'las páginas' };
  assert.deepEqual(resolveAnswers('sí', [pages]).answers, [{ id: pages.id, yes: true }]);
  assert.deepEqual(resolveAnswers('no, gracias', [pages]).answers, [{ id: pages.id, yes: false }]);
  const cart = { id: 'cart', text: '¿carrito?', action: 'y', short: 'el carrito' };
  assert.deepEqual(resolveAnswers('sí a la página, no al carrito', [cart, pages]).answers,
    [{ id: 'cart', yes: false }, { id: pages.id, yes: true }]);
});

test('barra de páginas: en un proyecto de Wyrd usa las rutas reales; en uno viejo, la suposición por nombre de archivo', () => {
  const files = base({ 'src/pages/SobreNosotros.tsx': page('SobreNosotros'), 'src/pages/admin/AdminDashboard.tsx': page('AdminDashboard'),
    [MODULE_MANIFEST_PATH]: JSON.stringify({ version: 1, modules: { accounts: { version: '1.0.0', hash: 'x' } } }) });
  assert.deepEqual(derivePageEntries(files).map((e) => e.route), ['/', '/sobre-nosotros']);
  const legacy = base({ 'src/pages/SobreNosotros.tsx': page('SobreNosotros') });
  assert.ok(derivePageEntries(legacy).some((e) => e.route === '/sobrenosotros'));
});

// 2026-10-23 — navegación de los paneles (check de Pilates): menú propio y cerrar sesión, sin depender de la IA.
test('panel sin layout propio: marco del módulo con el menú de sus rutas ("Inicio" primero) y cerrar sesión', async () => {
  const files = materializeModules(base({
    'src/pages/admin/Index.tsx': page('Index'),
    'src/pages/admin/Clases.tsx': page('Clases'),
    'src/pages/admin/Clientas.tsx': page('Clientas'),
    'src/pages/cliente/MisReservas.tsx': page('MisReservas'),
  }), MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['auth']), init: true }).files;
  files.set('src/lib/supabase.ts', 'export const supabase: any = null;\n');
  const { code } = assembleApp(files, { accounts: true });
  assert.match(code, /import \{ PanelLayout \} from '\.\/modules\/accounts\/PanelLayout';/);
  assert.match(code, /<PanelLayout title=\{"Panel de administración"\} siteLabel=\{"Ir al sitio"\} signOutLabel=\{"Cerrar sesión"\} links=\{\[\{"to":"\/admin","label":"Inicio"\},\{"to":"\/admin\/clases","label":"Clases"\},\{"to":"\/admin\/clientas","label":"Clientas"\}\]\}/);
  assert.match(code, /<PanelLayout title=\{"Mi cuenta"\}[^>]*links=\{\[\{"to":"\/cliente\/mis-reservas","label":"Mis Reservas"\}\]\}/);
  const panel = files.get('src/modules/accounts/PanelLayout.tsx');
  assert.match(panel, /signOut\(\)/);
  assert.match(panel, /<Outlet \/>/);
  files.set('src/App.tsx', code);
  const r = await compileFiles(Object.fromEntries(files));
  assert.equal(r.error, undefined, r.error);
});

test('con layout propio de la IA no se usa el marco del módulo', () => {
  const files = materializeModules(base({
    'src/components/admin/AdminLayout.tsx': "import { Outlet } from 'react-router-dom';\nexport function AdminLayout() { return <div><Outlet /></div>; }\n",
    'src/pages/admin/Index.tsx': page('Index'),
  }), MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['auth']), init: true }).files;
  const { code } = assembleApp(files, { accounts: true });
  assert.match(code, /<AdminLayout \/>/);
  assert.doesNotMatch(code, /PanelLayout/);
});

test('/login es UNO para todos: sin ?next lleva al panel de su rol', () => {
  const files = materializeModules(base(), MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['auth']), init: true }).files;
  const login = files.get('src/modules/accounts/LoginPage.tsx');
  assert.match(login, /roles\.includes\('admin'\) \? '\/admin' : roles\.includes\('cliente'\) \? '\/cliente' : roles\.length > 0 \? '\/' \+ roles\[0\]\.replace\(\/_\/g, '-'\) : '\/'/);
  assert.match(login, /next \? safeNext\(next\) : panel/);
});
