import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureAccessLinks } from '../src/utils/accessLinks.js';
import { siteLangOf, localizeRoute, planRouteRenames, linkFixesForRenames } from '../src/utils/routeLocale.js';
import { applyLinkFixes } from '../src/utils/linkAudit.js';

// 2026-10-21 — parte B de la entrega 4: idioma del sitio (rutas y enlace de acceso).
const site = (lang) => ['src/data/site.json', JSON.stringify({ lang })];
const FOOTER = ['src/components/layout/Footer.tsx', 'export default function Footer() {\n  return (\n    <footer>\n      <p>hola</p>\n    </footer>\n  );\n}\n'];
const HEADER_LIST = ['src/components/layout/Header.tsx', "const links = [\n  { label: 'Inicio', to: '/' },\n  { label: 'Contacto', to: '/contacto' },\n];\nexport default function Header() { return <header />; }\n"];
const HEADER_NAV = ['src/components/layout/Header.tsx', 'export default function Header() {\n  return (\n    <header>\n      <nav>\n        <a href="/">x</a>\n      </nav>\n    </header>\n  );\n}\n'];
const HEADER_BARE = ['src/components/layout/Header.tsx', 'export default function Header() {\n  return (\n    <header>\n      <div className="container">\n        <h1>Marca</h1>\n      </div>\n    </header>\n  );\n}\n'];
const HEADER_LOOSE = ['src/components/layout/Header.tsx', 'export default function Header() {\n  return (\n    <header>\n      <h1>Marca</h1>\n    </header>\n  );\n}\n'];
const run = (lang, ...entries) => ensureAccessLinks(new Map([...(lang ? [site(lang)] : []), ...entries]), { admin: true, cliente: true });

test('B2: el texto del enlace sale del idioma de site.json (UN solo enlace, a /login, en el menú)', () => {
  const es = run('es', FOOTER, HEADER_LIST);
  assert.match(es.files.get(HEADER_LIST[0]), /label: 'Acceso', to: '\/login'/);
  assert.doesNotMatch(es.files.get(HEADER_LIST[0]), /\/admin|\/cliente/);
  assert.equal(es.files.has(FOOTER[0]), false, 'el pie no se toca');
  const en = run('en', FOOTER, HEADER_LIST);
  assert.match(en.files.get(HEADER_LIST[0]), /label: 'Sign in', to: '\/login'/);
  assert.deepEqual(en.added, ['Sign in (menú) → /login']);
  assert.equal(en.langFallback, false);
});

test('B2: otro idioma → inglés y se registra; proyecto sin site.json sigue en español', () => {
  const other = run('fr', FOOTER, HEADER_LIST);
  assert.match(other.files.get(HEADER_LIST[0]), /'Sign in'/);
  assert.equal(other.langFallback, true);
  const none = run(null, FOOTER, HEADER_LIST);
  assert.match(none.files.get(HEADER_LIST[0]), /'Acceso'/);
  assert.deepEqual(siteLangOf(new Map()), { lang: 'es', fallback: false });
  assert.deepEqual(siteLangOf(new Map([['src/data/site.json', 'no es json']])), { lang: 'es', fallback: false });
});

test('B3: sin lista de menú → dentro del <nav>; sin <nav> → dentro del contenedor del header (Z9: nunca suelto antes de </header>); sin contenedor → aviso', () => {
  const nav = run('es', FOOTER, HEADER_NAV);
  assert.match(nav.files.get(HEADER_NAV[0]), /<Link to="\/login"[^>]*>Acceso<\/Link>\n\s*<\/nav>/);
  const bare = run('es', FOOTER, HEADER_BARE);
  const text = bare.files.get(HEADER_BARE[0]);
  assert.match(text, /<Link to="\/login"[^>]*>Acceso<\/Link>\n\s*<\/div>\n\s*<\/header>/);
  assert.deepEqual(run('es', FOOTER, HEADER_LOOSE).missed, ['menú']); // sin contenedor no se pega suelto
  assert.match(text, /import \{ Link \} from 'react-router-dom'/);
  const nothing = run('es', FOOTER, ['src/components/layout/Header.tsx', 'export default function Header() { return null; }\n']);
  assert.deepEqual(nothing.missed, ['menú']);
  // idempotente: ya hay enlace → no se vuelve a agregar
  const twice = ensureAccessLinks(new Map([site('es'), FOOTER, [HEADER_BARE[0], text]]), { admin: false, cliente: true });
  assert.equal(twice.files.size, 0);
});

test('B1: las rutas pasan al idioma del sitio; lo que no está en la tabla se deja y se lista', () => {
  assert.deepEqual(localizeRoute('/about', 'es'), { route: '/nosotros', changed: true, known: true });
  assert.deepEqual(localizeRoute('/servicios', 'en'), { route: '/services', changed: true, known: true });
  assert.deepEqual(localizeRoute('/nosotros', 'es'), { route: '/nosotros', changed: false, known: true });
  assert.deepEqual(localizeRoute('/historia-de-la-familia', 'es'), { route: '/historia-de-la-familia', changed: false, known: false });
  const routes = [
    { route: '/' }, { route: '/about' }, { route: '/contact' }, { route: '/clases' }, { route: '/zumba' },
    { route: '/login' }, { route: '/admin/clientes', access: 'admin' }, { route: '/cliente', access: 'cliente' },
  ];
  const plan = planRouteRenames(routes, 'es');
  assert.deepEqual(plan.renames, [{ from: '/about', to: '/nosotros' }, { from: '/contact', to: '/contacto' }]);
  assert.deepEqual(plan.unknown, ['/zumba']);
});

test('B1: nunca pisa una ruta que ya existe; no toca las de panel ni login', () => {
  const plan = planRouteRenames([{ route: '/about' }, { route: '/nosotros' }], 'es');
  assert.deepEqual(plan.renames, []);
  const panel = planRouteRenames([{ route: '/admin/about', access: 'admin' }, { route: '/login' }, { route: '/reset-password' }], 'es');
  assert.deepEqual(panel.renames, []);
});

test('B1: los enlaces existentes se reescriben a la ruta nueva (sin tocar ?query, #ancla ni ${…})', () => {
  const files = new Map([
    ['src/components/layout/Header.tsx', `const l = [{ label: 'Nosotros', to: '/about' }, { label: 'Hola', to: '/about?x=1#a' }];\n<Link to="/contact">c</Link>\n<Link to={\`/about/\${id}\`}>d</Link>\n<a href="/">x</a>`],
    ['src/pages/Index.tsx', `navigate('/about');`],
  ]);
  const fixes = linkFixesForRenames(files, [{ from: '/about', to: '/nosotros' }, { from: '/contact', to: '/contacto' }]);
  const out = applyLinkFixes(files, fixes);
  const header = out.get('src/components/layout/Header.tsx');
  assert.match(header, /to: '\/nosotros' \}/);
  assert.match(header, /to: '\/nosotros\?x=1#a'/);
  assert.match(header, /<Link to="\/contacto">/);
  assert.match(header, /\/about\/\$\{id\}/); // dinámico: no se toca
  assert.match(out.get('src/pages/Index.tsx'), /navigate\('\/nosotros'\)/);
});
