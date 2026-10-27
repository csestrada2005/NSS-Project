import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectOrphans, linkedRoutes, labelOfRoute } from '../src/utils/wiringCheck.js';
import { assembleApp } from '../src/utils/appAssembler.js';
import { ensureAccessLinks } from '../src/utils/accessLinks.js';

// 2026-10-27 — bloque 6B (regla de Samuel): nada queda sin conectar a menos que se haya pedido claramente.
const PAGE = 'export default function P() { return null; }';
const HEADER = `import { Link } from 'react-router-dom';
const navLinks = [
  { label: 'Inicio', to: '/' },
  { label: 'Servicios', to: '/servicios' },
];
export function Header() { return <header><nav>{navLinks.map((l) => <Link key={l.to} to={l.to}>{l.label}</Link>)}</nav></header>; }
`;
const site = (extra = {}) => new Map(Object.entries({
  'src/components/layout/Header.tsx': HEADER,
  'src/pages/Index.tsx': PAGE,
  'src/pages/NotFound.tsx': PAGE,
  'src/pages/Servicios.tsx': PAGE,
  'src/pages/Contacto.tsx': PAGE,
  ...extra,
}));
const routesOf = (files, accounts = false) => assembleApp(files, { accounts, routes: {} }).routes;

test('una página a la que ningún enlace llega se conecta al menú, con su nombre; las demás no se tocan', () => {
  const files = site();
  const r = connectOrphans(files, routesOf(files));
  assert.deepEqual(r.linked, [{ route: '/contacto', label: 'Contacto', in: 'src/components/layout/Header.tsx' }]);
  assert.deepEqual(r.missed, []);
  assert.match(r.files.get('src/components/layout/Header.tsx'), /\{ label: 'Contacto', to: '\/contacto' \},\n\];/);
  assert.match(r.files.get('src/components/layout/Header.tsx'), /\{ label: 'Servicios', to: '\/servicios' \},/);
});

test('idempotente: después de conectarla ya no es huérfana', () => {
  const files = site();
  const first = connectOrphans(files, routesOf(files));
  const again = connectOrphans(new Map([...files, ...first.files]), routesOf(files));
  assert.deepEqual([again.files.size, again.linked, again.missed], [0, [], []]);
});

test('cualquier enlace cuenta: desde otra página (Link, href, navigate) o desde el pie; sólo un ancla a / no', () => {
  const files = site({
    'src/pages/Servicios.tsx': "import { Link } from 'react-router-dom';\nexport default function S() { return <Link to=\"/contacto\">Escríbenos</Link>; }",
  });
  assert.equal(connectOrphans(files, routesOf(files)).linked.length, 0);
  const viaNavigate = site({ 'src/pages/Servicios.tsx': "export default function S() { const go = useNavigate(); return <button onClick={() => navigate('/contacto')}>x</button>; }" });
  assert.equal(connectOrphans(viaNavigate, routesOf(viaNavigate)).linked.length, 0);
  const viaFooter = site({ 'src/components/layout/Footer.tsx': '<footer><a href="/contacto">Contacto</a></footer>' });
  assert.equal(connectOrphans(viaFooter, routesOf(viaFooter)).linked.length, 0);
  const anchorOnly = site({ 'src/components/layout/Footer.tsx': '<footer><a href="/#contacto">Contacto</a></footer>' });
  assert.deepEqual(connectOrphans(anchorOnly, routesOf(anchorOnly)).linked.map((l) => l.route), ['/contacto']);
});

test('lo que no es una página del sitio no cuenta como huérfano: Index, NotFound, login, reset-password, :parámetros y redirecciones', () => {
  const files = site({ 'src/pages/Servicios.tsx': PAGE });
  files.delete('src/pages/Contacto.tsx');
  const routes = [
    ...routesOf(files),
    { route: '/login', file: 'src/modules/accounts/LoginPage.tsx', access: 'public' },
    { route: '/reset-password', file: 'src/modules/accounts/ResetPassword.tsx', access: 'public' },
    { route: '/servicios/:id', file: 'src/pages/Servicios.tsx', access: 'public' },
    { route: '/nuevo', file: 'src/pages/Servicios.tsx', access: 'public', redirect: true },
  ];
  assert.deepEqual(connectOrphans(files, routes).linked, []);
});

test('sin dónde ponerlo se dice (missed), nunca se queda callado ni se inventa el menú', () => {
  const bare = site({ 'src/components/layout/Header.tsx': 'export const Header = () => null;\n' });
  const r = connectOrphans(bare, routesOf(bare));
  assert.deepEqual([r.files.size, r.missed], [0, ['/contacto', '/servicios']]);
  const noHeader = site();
  noHeader.delete('src/components/layout/Header.tsx');
  assert.deepEqual(connectOrphans(noHeader, routesOf(noHeader)).missed, ['/contacto', '/servicios']);
});

test('panel con marco PROPIO de la IA: su página huérfana se conecta en ese marco; el marco de Wyrd y la zona de un rol no se tocan', () => {
  const layout = "import { NavLink, Outlet } from 'react-router-dom';\nconst items = [\n  { label: 'Resumen', to: '/admin' },\n];\nexport function AdminLayout() { return <div><nav>{items.map((i) => <NavLink key={i.to} to={i.to}>{i.label}</NavLink>)}</nav><Outlet /></div>; }\n";
  const files = site({
    'src/modules/manifest.json': JSON.stringify({ version: 1, modules: { accounts: { version: '2.2.0', hash: 'x', sql: 'applied', mode: 'clientes' } } }),
    'src/pages/admin/Dashboard.tsx': PAGE,
    'src/pages/admin/Reservas.tsx': PAGE,
    'src/components/admin/AdminLayout.tsx': layout,
    'src/components/layout/Header.tsx': HEADER.replace("{ label: 'Servicios', to: '/servicios' },", "{ label: 'Servicios', to: '/servicios' },\n  { label: 'Contacto', to: '/contacto' },\n  { label: 'Acceso', to: '/login' },"),
  });
  const own = connectOrphans(files, routesOf(files, true));
  assert.deepEqual(own.linked, [{ route: '/admin/reservas', label: 'Reservas', in: 'src/components/admin/AdminLayout.tsx' }]);
  assert.match(own.files.get('src/components/admin/AdminLayout.tsx'), /\{ label: 'Reservas', to: '\/admin\/reservas' \},/);
  // sin marco propio (PanelLayout de Wyrd arma su menú solo desde las rutas): nada
  const wyrd = new Map(files);
  wyrd.delete('src/components/admin/AdminLayout.tsx');
  assert.deepEqual(connectOrphans(wyrd, routesOf(wyrd, true)).linked, []);
});

test('de punta a punta con el enlace de acceso: Header recibe «Acceso» y la página huérfana, cada uno una vez', () => {
  const files = site({
    'src/modules/manifest.json': JSON.stringify({ version: 1, modules: { accounts: { version: '2.2.0', hash: 'x', sql: 'applied', mode: 'clientes' } } }),
    'src/pages/cliente/MisReservas.tsx': PAGE,
  });
  const routes = routesOf(files, true);
  const access = ensureAccessLinks(files, { admin: false, cliente: true });
  const withAccess = new Map([...files, ...access.files]);
  const wired = connectOrphans(withAccess, routes);
  const header = wired.files.get('src/components/layout/Header.tsx');
  assert.equal((header.match(/'Acceso'/g) ?? []).length, 1);
  assert.equal((header.match(/'Contacto'/g) ?? []).length, 1);
  assert.doesNotMatch(header, /\/cliente|\/admin/);
});

test('etiquetas y lectura de enlaces', () => {
  assert.equal(labelOfRoute('/sobre-nosotros'), 'Sobre nosotros');
  assert.equal(labelOfRoute('/admin/reservas'), 'Reservas');
  assert.deepEqual([...linkedRoutes(new Map([['src/a.tsx', '<Link to="/x#y">a</Link> <a href="/y?z=1">b</a>'], ['src/a.test.tsx', '<Link to="/solo-test">t</Link>'], ['src/modules/m.tsx', '<Link to="/modulo">m</Link>']]))].sort(), ['/x', '/y']);
});
