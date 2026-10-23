import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureAccessLinks } from '../src/utils/accessLinks.js';
import { collectLinks } from '../src/utils/linkAudit.js';
import { siteRoutesNote } from '../src/utils/appAssembler.js';
import { compileFiles } from './compiler.js';

// Enlace de acceso al panel (2026-10-20). Header y Footer como los de Movimiento Norte (fisio.zip):
// el menú es un arreglo `navLinks` y el pie trae 3 enlaces; ninguno llevaba al panel.
const HEADER = `import { Link, NavLink } from 'react-router-dom';

const navLinks = [
  { label: 'Inicio', to: '/#inicio' },
  { label: 'Servicios', to: '/servicios' },
  { label: 'Contacto', to: '/contacto' },
];

export function Header() {
  return (
    <header>
      <Link to="/">Marca</Link>
      <nav>
        {navLinks.map(({ label, to }) => (<NavLink key={to} to={to}>{label}</NavLink>))}
      </nav>
    </header>
  );
}
`;
const FOOTER = `import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer className="bg-muted">
      <div className="container">
        <Link to="/">Inicio</Link>
        <Link to="/servicios">Servicios</Link>
      </div>
    </footer>
  );
}
`;
const site = (extra = {}) => new Map(Object.entries({ 'src/components/layout/Header.tsx': HEADER, 'src/components/layout/Footer.tsx': FOOTER, ...extra }));

test('sólo panel de admin → "Acceso" discreto en el pie, a /admin; el menú no se toca', () => {
  const r = ensureAccessLinks(site(), { admin: true, cliente: false });
  assert.deepEqual([...r.files.keys()], ['src/components/layout/Footer.tsx']);
  const footer = r.files.get('src/components/layout/Footer.tsx');
  assert.match(footer, /<Link to="\/admin"[^>]*>Acceso<\/Link>/);
  assert.ok(footer.indexOf('Acceso') < footer.indexOf('</footer>'));
  assert.deepEqual(r.added, ['Acceso (pie) → /admin']);
});

test('con panel de clientes → "Mi cuenta" visible en el MENÚ, a /cliente (se suma al arreglo del menú)', () => {
  const r = ensureAccessLinks(site(), { admin: false, cliente: true });
  assert.deepEqual([...r.files.keys()], ['src/components/layout/Header.tsx']);
  const header = r.files.get('src/components/layout/Header.tsx');
  assert.match(header, /\{ label: 'Mi cuenta', to: '\/cliente' \},\n\];/);
  assert.match(header, /\{ label: 'Contacto', to: '\/contacto' \},/);          // lo que había se conserva
});

test('con los dos paneles: cada enlace en su lugar', () => {
  const r = ensureAccessLinks(site(), { admin: true, cliente: true });
  assert.deepEqual([...r.files.keys()].sort(), ['src/components/layout/Footer.tsx', 'src/components/layout/Header.tsx']);
  assert.deepEqual(r.added.sort(), ['Acceso (pie) → /admin', 'Mi cuenta (menú) → /cliente']);
});

test('idempotente, y si el menú o el pie ya enlazan a /login o al panel (lo puso la IA) no se agrega nada', () => {
  const first = ensureAccessLinks(site(), { admin: true, cliente: true });
  const again = ensureAccessLinks(new Map([...site(), ...first.files]), { admin: true, cliente: true });
  assert.deepEqual([again.files.size, again.added], [0, []]);
  const withLogin = site({ 'src/components/layout/Header.tsx': HEADER.replace("{ label: 'Contacto', to: '/contacto' },", "{ label: 'Contacto', to: '/contacto' },\n  { label: 'Entrar', to: '/login' },") });
  // 2026-10-23: un "Entrar" → /login sirve para clientes, pero NO sustituye el "Acceso" del pie (la entrada del dueño).
  const r = ensureAccessLinks(withLogin, { admin: true, cliente: true });
  assert.deepEqual(r.added, ['Acceso (pie) → /admin']);
  assert.equal(ensureAccessLinks(withLogin, { admin: false, cliente: true }).files.size, 0);
});

test('menú con otras claves ({ name, href }) y sin arreglo (sólo <nav>): se adapta o cae al <nav>', () => {
  const other = HEADER.replaceAll('label:', 'name:').replaceAll(' to:', ' href:').replace('{ label', '{ name').replace('({ name, to })', '({ name, href })');
  const r = ensureAccessLinks(site({ 'src/components/layout/Header.tsx': other }), { admin: false, cliente: true });
  assert.match(r.files.get('src/components/layout/Header.tsx'), /\{ name: 'Mi cuenta', href: '\/cliente' \}/);
  const noArray = "export function Header() { return <header><nav><a href=\"/x\">x</a></nav></header>; }\n";
  const r2 = ensureAccessLinks(site({ 'src/components/layout/Header.tsx': noArray }), { admin: false, cliente: true });
  const h = r2.files.get('src/components/layout/Header.tsx');
  assert.match(h, /^import \{ Link \} from 'react-router-dom';/);
  assert.ok(h.indexOf('Mi cuenta') < h.indexOf('</nav>'));
  // Sin <nav> ni arreglo: no se inventa; se reporta.
  const nothing = ensureAccessLinks(site({ 'src/components/layout/Header.tsx': 'export const Header = () => null;\n' }), { admin: false, cliente: true });
  assert.deepEqual([nothing.files.size, nothing.missed], [0, ['menú']]);
});

test('lo agregado queda como enlace interno válido, y el pie y el menú con el enlace compilan', async () => {
  const r = ensureAccessLinks(site(), { admin: true, cliente: true });
  const files = new Map([...site(), ...r.files]);
  const paths = [...files].flatMap(([f, s]) => collectLinks(f, s)).map((l) => l.path);
  assert.ok(paths.includes('/admin') && paths.includes('/cliente'));
  files.set('src/main.tsx', "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport { BrowserRouter } from 'react-router-dom';\nimport { Header } from './components/layout/Header';\nimport { Footer } from './components/layout/Footer';\nReactDOM.createRoot(document.getElementById('root')).render(<BrowserRouter><Header /><Footer /></BrowserRouter>);\n");
  const result = await compileFiles(Object.fromEntries(files));
  assert.equal(result.error, undefined, result.error);
});

test('SITE ROUTES: lista cada ruta una vez, con el panel marcado', () => {
  const note = siteRoutesNote([
    { route: '/', file: 'src/pages/Index.tsx', access: 'public' },
    { route: '/admin/clientes/editar/:id', file: 'src/pages/admin/ClientForm.tsx', access: 'admin' },
    { route: '/admin/clientes/editar/:id', file: 'src/pages/admin/ClientForm.tsx', access: 'admin' },
  ]);
  assert.match(note, /^SITE ROUTES/);
  assert.equal((note.match(/editar\/:id/g) ?? []).length, 1);
  assert.match(note, /\/admin\/clientes\/editar\/:id {2}— pages\/admin\/ClientForm\.tsx \(admin panel/);
});

test('sin panel (se quitó su última página): el «Acceso» que puso Wyrd se va; un enlace de la IA al panel no se toca', () => {
  const files = new Map([['src/components/layout/Footer.tsx', FOOTER]]);
  const withLink = ensureAccessLinks(files, { admin: true, cliente: false }).files.get('src/components/layout/Footer.tsx');
  const dropped = ensureAccessLinks(new Map([['src/components/layout/Footer.tsx', withLink]]), { admin: false, cliente: false, dropAdmin: true });
  assert.equal(dropped.dropped, true);
  assert.doesNotMatch(dropped.files.get('src/components/layout/Footer.tsx'), /to="\/admin"/);
  // Sin dropAdmin (o con panel) no se quita nada.
  assert.equal(ensureAccessLinks(new Map([['src/components/layout/Footer.tsx', withLink]]), { admin: false, cliente: false }).files.size, 0);
  const aiLink = FOOTER.replace('</footer>', '<Link to="/admin">Panel</Link></footer>');
  assert.equal(ensureAccessLinks(new Map([['src/components/layout/Footer.tsx', aiLink]]), { admin: false, cliente: false, dropAdmin: true }).files.size, 0);
});
