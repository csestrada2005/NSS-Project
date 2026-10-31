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

const HEADER_FILE = 'src/components/layout/Header.tsx';
const FOOTER_FILE = 'src/components/layout/Footer.tsx';

test('Z9 (AC-A): con SOLO panel de admin no hay enlace público; se avisa para decirle al dueño que entra por /login', () => {
  const r = ensureAccessLinks(site(), { admin: true, cliente: false });
  assert.equal(r.files.size, 0);
  assert.deepEqual(r.added, []);
  assert.equal(r.adminOnly, true);
  assert.equal(ensureAccessLinks(site(), { admin: true, cliente: true }).adminOnly, false);
  assert.equal(ensureAccessLinks(site(), { admin: false, cliente: false }).adminOnly, false);
});

test('con panel de clientes, o con la zona de un rol del dueño: UN enlace «Acceso» en el MENÚ, a /login (el pie no se toca)', () => {
  for (const panels of [{ admin: false, cliente: true }, { admin: false, cliente: false, roles: true }]) {
    const r = ensureAccessLinks(site(), panels);
    assert.deepEqual(r.added, ['Acceso (menú) → /login']);
    assert.doesNotMatch(r.files.get(HEADER_FILE), /\/cliente|\/admin/);
  }
});

test('con TODOS los paneles sigue siendo UN solo enlace (no uno por panel)', () => {
  const r = ensureAccessLinks(site(), { admin: true, cliente: true, roles: true });
  assert.deepEqual([...r.files.keys()], [HEADER_FILE]);
  assert.equal((r.files.get(HEADER_FILE).match(/'Acceso'/g) ?? []).length, 1);
});

test('sin ningún panel no se agrega nada', () => {
  assert.equal(ensureAccessLinks(site(), { admin: false, cliente: false }).files.size, 0);
});

test('idempotente, y los sitios que ya enlazan a /login, /admin o /cliente (la IA, o Wyrd antes de este cambio) se dejan como están', () => {
  const first = ensureAccessLinks(site(), { admin: true, cliente: true });
  const again = ensureAccessLinks(new Map([...site(), ...first.files]), { admin: true, cliente: true });
  assert.deepEqual([again.files.size, again.added], [0, []]);
  const withLogin = site({ [HEADER_FILE]: HEADER.replace("{ label: 'Contacto', to: '/contacto' },", "{ label: 'Contacto', to: '/contacto' },\n  { label: 'Entrar', to: '/login' },") });
  assert.equal(ensureAccessLinks(withLogin, { admin: true, cliente: true }).files.size, 0);
  // sitio de antes: «Acceso» → /admin en el pie y «Mi cuenta» → /cliente en el menú
  const oldFooter = FOOTER.replace('</footer>', '<Link to="/admin">Acceso</Link></footer>');
  assert.equal(ensureAccessLinks(site({ [FOOTER_FILE]: oldFooter }), { admin: true, cliente: false }).files.size, 0);
  const oldHeader = HEADER.replace("{ label: 'Contacto', to: '/contacto' },", "{ label: 'Contacto', to: '/contacto' },\n  { label: 'Mi cuenta', to: '/cliente' },");
  assert.equal(ensureAccessLinks(site({ [HEADER_FILE]: oldHeader }), { admin: false, cliente: true }).files.size, 0);
});

test('menú con otras claves ({ name, href }) y sin arreglo (sólo <nav>): se adapta o cae al <nav>', () => {
  const other = HEADER.replaceAll('label:', 'name:').replaceAll(' to:', ' href:').replace('{ label', '{ name').replace('({ name, to })', '({ name, href })');
  const r = ensureAccessLinks(site({ [HEADER_FILE]: other }), { admin: false, cliente: true });
  assert.match(r.files.get(HEADER_FILE), /\{ name: 'Acceso', href: '\/login' \}/);
  const noArray = "export function Header() { return <header><nav><a href=\"/x\">x</a></nav></header>; }\n";
  const r2 = ensureAccessLinks(site({ [HEADER_FILE]: noArray }), { admin: false, cliente: true });
  const h = r2.files.get(HEADER_FILE);
  assert.match(h, /^import \{ Link \} from 'react-router-dom';/);
  assert.ok(h.indexOf('Acceso') < h.indexOf('</nav>'));
  // Sin <nav> ni arreglo: no se inventa; se reporta.
  const nothing = ensureAccessLinks(site({ [HEADER_FILE]: 'export const Header = () => null;\n' }), { admin: false, cliente: true });
  assert.deepEqual([nothing.files.size, nothing.missed], [0, ['menú']]);
});

test('lo agregado queda como enlace interno válido, y el menú con el enlace compila', async () => {
  const r = ensureAccessLinks(site(), { admin: true, cliente: true });
  const files = new Map([...site(), ...r.files]);
  const paths = [...files].flatMap(([f, s]) => collectLinks(f, s)).map((l) => l.path);
  assert.ok(paths.includes('/login'));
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

test('sin panel (se quitó su última página): el «Acceso» del pie que Wyrd puso en los sitios de antes se va; un enlace de la IA al panel no se toca', () => {
  // El bloque EXACTO que Wyrd escribía antes de 2026-10-27 (ya no se crea, pero en sitios viejos puede estar).
  const block = '      <div className="container mx-auto px-4 pb-6 text-center text-xs opacity-70">\n' +
    '        <Link to="/admin" className="underline underline-offset-2 hover:opacity-100">Acceso</Link>\n' +
    '      </div>\n    ';
  const withLink = FOOTER.replace('</footer>', block + '</footer>');
  const dropped = ensureAccessLinks(new Map([[FOOTER_FILE, withLink]]), { admin: false, cliente: false, dropAdmin: true });
  assert.equal(dropped.dropped, true);
  assert.doesNotMatch(dropped.files.get(FOOTER_FILE), /to="\/admin"/);
  // Sin dropAdmin (o con panel) no se quita nada.
  assert.equal(ensureAccessLinks(new Map([[FOOTER_FILE, withLink]]), { admin: false, cliente: false }).files.size, 0);
  const aiLink = FOOTER.replace('</footer>', '<Link to="/admin">Panel</Link></footer>');
  assert.equal(ensureAccessLinks(new Map([[FOOTER_FILE, aiLink]]), { admin: false, cliente: false, dropAdmin: true }).files.size, 0);
});

test('Z9: header sin menú ni <nav>: el enlace va DENTRO del contenedor del header, nunca suelto antes de </header>', () => {
  const header = `export function Header() {
  return (
    <header className="fixed">
      <div className="container">
        <a href="/">Marca</a>
      </div>
    </header>
  );
}
`;
  const h = ensureAccessLinks(site({ [HEADER_FILE]: header }), { admin: false, cliente: true }).files.get(HEADER_FILE);
  assert.ok(h.indexOf('Acceso') > h.indexOf('<div className="container">'));
  assert.ok(h.indexOf('Acceso') < h.indexOf('</div>'));
  assert.doesNotMatch(h, /<\/Link>\s*<\/header>/);
  // Sin ningún contenedor: no se pega suelto, se reporta.
  const bare = `export function Header() { return <header><a href="/">Marca</a></header>; }
`;
  const r = ensureAccessLinks(site({ [HEADER_FILE]: bare }), { admin: false, cliente: true });
  assert.deepEqual([r.files.size, r.missed], [0, ['menú']]);
});
