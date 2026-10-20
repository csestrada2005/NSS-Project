import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleApp, normalizeDeclared, isValidRoute, routesForFile } from '../src/utils/appAssembler.js';
import { auditLinks, applyLinkFixes, matchRoute, collectLinks, linkRepairMessage } from '../src/utils/linkAudit.js';
import { MODULES, MODULE_MANIFEST_PATH } from '../src/services/modules/catalog.js';
import { materializeModules } from '../src/utils/moduleMaterialize.js';
import { compileFiles } from './compiler.js';

// Rutas del panel declaradas por el plan + revisor de enlaces (2026-10-20).
// Caso real de Movimiento Norte (fisio.zip): la IA escribió las páginas del panel navegando a
// /admin/clientes… y Wyrd las había montado en /admin/client-list… → todo el panel daba 404.

const page = (name) => `const ${name} = () => <main>${name}</main>;\nexport default ${name};\n`;
const base = (extra = {}) => new Map(Object.entries({
  'src/main.tsx': "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')).render(<App />);\n",
  'src/components/layout/Layout.tsx': "import { Outlet } from 'react-router-dom';\nexport default function Layout() { return <div><Outlet /></div>; }\n",
  'src/pages/Index.tsx': page('Index'),
  'src/pages/NotFound.tsx': page('NotFound'),
  ...extra,
}));

const DASH = "import { Link } from 'react-router-dom';\nexport default function Dashboard() { return <Link to=\"/admin/clientes\">Clientes</Link>; }\n";
const LIST = "import { useNavigate } from 'react-router-dom';\nexport default function ClientList() {\n  const navigate = useNavigate();\n  const go = (id) => navigate(`/admin/clientes/editar/${id}`);\n  return <button onClick={() => navigate('/admin/clientes/nuevo')}>Nuevo</button>;\n}\n";
const FORM = "import { Link } from 'react-router-dom';\nexport default function ClientForm() { return <Link to=\"/admin/clientes\">Volver</Link>; }\n";
const panelSite = (extra = {}) => base({
  'src/pages/admin/Dashboard.tsx': DASH, 'src/pages/admin/ClientList.tsx': LIST, 'src/pages/admin/ClientForm.tsx': FORM, ...extra,
});
const DECLARED = {
  'src/pages/admin/Dashboard.tsx': { routes: ['/admin'], access: 'admin' },
  'src/pages/admin/ClientList.tsx': { routes: ['/admin/clientes'], access: 'admin' },
  'src/pages/admin/ClientForm.tsx': { routes: ['/admin/clientes/nuevo', '/admin/clientes/editar/:id'], access: 'admin' },
};

test('matchRoute: como React Router (:param) y un ${…} del enlace acepta cualquier segmento', () => {
  assert.equal(matchRoute('/admin/clientes/editar/:id', '/admin/clientes/editar/12'), true);
  assert.equal(matchRoute('/admin/clientes/editar/:id', '/admin/clientes/editar/:x'), true);   // `${id}` en una plantilla
  assert.equal(matchRoute('/admin/clientes', '/admin/clientes/nuevo'), false);
  assert.equal(matchRoute('/admin/clientes/nuevo', '/admin/clientes/:x'), true);               // en ejecución: no se puede saber → no es error
  assert.equal(matchRoute('/Servicios', '/servicios'), true);
  assert.equal(matchRoute('/admin/*', '/admin/lo/que/sea'), true);
  assert.equal(matchRoute('/admin', '/admin/clientes'), false);
});

test('collectLinks: lee to=, href=, navigate() y objetos { to }, también en plantillas; ignora externos, anclas y archivos', () => {
  const src = [
    '<Link to="/a">x</Link> <a href=\'/b\'>x</a> <Link to={"/c"}>x</Link> <Link to={`/d/${id}`}>x</Link>',
    "navigate('/e'); navigate(`/f/${row.id}/ver`); navigate(-1);",
    "const nav = [{ label: 'x', to: '/g' }]; const ext = 'https://x.com'; <a href=\"#top\">x</a> <a href=\"/menu.pdf\">x</a> <a href=\"mailto:a@b.c\">x</a>",
  ].join('\n');
  const got = collectLinks('src/x.tsx', src).map((l) => l.path).sort();
  assert.deepEqual(got, ['/a', '/b', '/c', '/d/:x', '/e', '/f/:x/ver', '/g']);
});

test('caso real: con las rutas declaradas por el plan (con :id) ningún enlace del panel está roto', () => {
  const files = panelSite();
  const { routes, code } = assembleApp(files, { accounts: true, routes: DECLARED });
  assert.deepEqual(routes.filter((r) => !r.redirect).map((r) => r.route).sort(),
    ['/', '/admin', '/admin/clientes', '/admin/clientes/editar/:id', '/admin/clientes/nuevo', '/login', '/reset-password']);
  assert.match(code, /path="\/admin\/clientes\/editar\/:id" element=\{<PaneladminClientForm \/>\}/);
  assert.match(code, /<RequireRole allow=\{\['admin'\]\} \/>/);
  const a = auditLinks(files, routes);
  assert.deepEqual([a.problems, a.linkFixes, a.tableFixes, a.needsAi], [[], [], [], []]);
});

test('sin rutas declaradas, el panel por nombre de archivo rompe los enlaces: varias candidatas → no se adivina, todo a la IA', () => {
  const files = panelSite();
  const { routes } = assembleApp(files, { accounts: true });   // /admin, /admin/client-list, /admin/client-form
  assert.deepEqual(routes.filter((r) => !r.redirect).map((r) => r.route).sort(), ['/', '/admin', '/admin/client-form', '/admin/client-list', '/login', '/reset-password']);
  const a = auditLinks(files, routes);
  // /admin/clientes lo enlazan 2 archivos, pero hay DOS rutas huérfanas del mismo tamaño: no se adivina cuál es.
  assert.deepEqual(a.tableFixes, []);
  assert.deepEqual(a.linkFixes, []);
  assert.deepEqual(a.needsAi.map((n) => n.target).sort(), ['/admin/clientes', '/admin/clientes', '/admin/clientes/editar/:x', '/admin/clientes/nuevo']);
  assert.match(linkRepairMessage(a.needsAi[0], routes), /\/admin\/client-list/);
});

test('la TABLA se corrige (no los archivos) cuando 2+ archivos apuntan a la misma ruta y UNA sola ruta huérfana tiene su forma', () => {
  const files = base({
    'src/pages/admin/Dashboard.tsx': DASH, 'src/pages/admin/ClientForm.tsx': FORM,
    'src/pages/admin/ClientList.tsx': 'export default function ClientList() { return <p>lista</p>; }\n',
  });
  const declared = {
    'src/pages/admin/Dashboard.tsx': { routes: ['/admin'], access: 'admin' },
    'src/pages/admin/ClientList.tsx': { routes: ['/admin/lista-de-clientes'], access: 'admin' },
    'src/pages/admin/ClientForm.tsx': { routes: ['/admin/clientes/nuevo'], access: 'admin' },
  };
  const { routes } = assembleApp(files, { accounts: true, routes: declared });
  const a = auditLinks(files, routes);
  // Dashboard y ClientForm apuntan a /admin/clientes; sólo /admin/lista-de-clientes no recibe ningún enlace.
  assert.deepEqual(a.tableFixes, [{ file: 'src/pages/admin/ClientList.tsx', from: '/admin/lista-de-clientes', to: '/admin/clientes' }]);
  assert.deepEqual([a.linkFixes, a.needsAi], [[], []]);
});

test('corrección de enlace sin IA sólo si es inequívoca: la misma ruta con otra grafía; lo dudoso queda intacto y va a la IA', () => {
  const files = base({
    'src/pages/admin/Lista.tsx': "import { Link } from 'react-router-dom';\nexport default function L() { return <><Link to=\"/admin/ClientesList\">a</Link><Link to=\"/admin/otra-cosa\">b</Link></>; }\n",
    'src/pages/admin/ClientesList.tsx': 'export default function C() { return <p>c</p>; }\n',
    'src/pages/admin/Tercera.tsx': 'export default function T() { return <p>t</p>; }\n',
  });
  const declared = {
    'src/pages/admin/Lista.tsx': { routes: ['/admin'], access: 'admin' },
    'src/pages/admin/ClientesList.tsx': { routes: ['/admin/clientes-list'], access: 'admin' },
    'src/pages/admin/Tercera.tsx': { routes: ['/admin/tercera'], access: 'admin' },
  };
  const { routes } = assembleApp(files, { accounts: true, routes: declared });
  const a = auditLinks(files, routes);
  assert.deepEqual(a.linkFixes.map((f) => [f.body, f.to]), [['/admin/ClientesList', '/admin/clientes-list']]);   // grafía: inequívoco
  assert.deepEqual(a.needsAi.map((n) => n.target), ['/admin/otra-cosa']);                                       // hay dos hermanas: no se adivina
  const fixed = applyLinkFixes(files, a.linkFixes);
  assert.ok(fixed.get('src/pages/admin/Lista.tsx').includes('to="/admin/clientes-list"'));
  assert.ok(fixed.get('src/pages/admin/Lista.tsx').includes('to="/admin/otra-cosa"'));                         // lo dudoso queda intacto
});

test('la única ruta hermana bajo el mismo prefijo sí es inequívoca', () => {
  const files = base({
    'src/pages/admin/Dashboard.tsx': "import { Link } from 'react-router-dom';\nexport default function D() { return <Link to=\"/admin/otra-cosa\">b</Link>; }\n",
    'src/pages/admin/Unica.tsx': 'export default function U() { return <p>u</p>; }\n',
  });
  const declared = { 'src/pages/admin/Dashboard.tsx': { routes: ['/admin'], access: 'admin' }, 'src/pages/admin/Unica.tsx': { routes: ['/admin/unica'], access: 'admin' } };
  const { routes } = assembleApp(files, { accounts: true, routes: declared });
  const a = auditLinks(files, routes);
  assert.deepEqual(a.linkFixes.map((f) => [f.body, f.to, f.why]), [['/admin/otra-cosa', '/admin/unica', 'la única ruta bajo el mismo prefijo']]);
});

test('un enlace con ${…} nunca se reescribe sin IA; los de módulos y kits no se revisan; lo armado en ejecución se salta', () => {
  const files = base({
    'src/pages/admin/Lista.tsx': 'export default function L({ id, dyn }) { go(`/admin/clietes/${id}`); go(dyn); return <a href={`${dyn}/x`}>x</a>; }\n',
    'src/pages/admin/Otra.tsx': 'export default function O() { return null; }\n',
  });
  const declared = { 'src/pages/admin/Lista.tsx': { routes: ['/admin'], access: 'admin' }, 'src/pages/admin/Otra.tsx': { routes: ['/admin/clientes/:id'], access: 'admin' } };
  const { routes } = assembleApp(files, { accounts: true, routes: declared });
  const a = auditLinks(files, routes);
  assert.deepEqual(a.linkFixes, []);
  assert.deepEqual(a.needsAi.map((n) => n.target), []);  // `go(...)` no es navigate/to/href y `${dyn}/x` es en ejecución: ni se miran
  const withModule = new Map([...files, ['src/modules/accounts/X.tsx', '<Link to="/nada">x</Link>']]);
  assert.equal(auditLinks(withModule, routes).problems.length, 0);
  const dynamicTypo = new Map([...files, ['src/pages/admin/Lista.tsx', 'export default function L({ id }) { return <Link to={`/admin/clietes/${id}`}>x</Link>; }\n']]);
  const b = auditLinks(dynamicTypo, routes);
  assert.deepEqual(b.linkFixes, []);                                    // con ${…} jamás se corrige sin IA
  assert.deepEqual(b.needsAi.map((n) => n.target), ['/admin/clietes/:x']);
});

test('declaraciones del plan: textos, listas y {routes, access}; rutas del panel sólo bajo su rol', () => {
  assert.deepEqual(normalizeDeclared('/x'), { routes: ['/x'], access: null });
  assert.deepEqual(normalizeDeclared({ routes: ['/admin'], access: 'admin' }), { routes: ['/admin'], access: 'admin' });
  assert.deepEqual(normalizeDeclared({ route: '/a', access: 'raro' }), { routes: ['/a'], access: null });
  assert.equal(isValidRoute('/admin/clientes/editar/:id', 'admin'), true);
  assert.equal(isValidRoute('/cliente/mis-citas', 'admin'), false);          // el panel de admin no puede colgar de /cliente
  assert.equal(isValidRoute('/admin/Clientes', 'admin'), false);             // minúsculas
  assert.equal(isValidRoute('/nosotros', 'public'), true);
  assert.equal(isValidRoute('/admin/x', 'public'), false);                  // pública = una sola palabra
  assert.deepEqual(routesForFile('src/pages/admin/ClientForm.tsx', DECLARED), ['/admin/clientes/nuevo', '/admin/clientes/editar/:id']);
  assert.deepEqual(routesForFile('src/pages/NosotrosPage.tsx', {}), ['/nosotros']);
});

test('rutas de panel inválidas caen al nombre del archivo; si nadie declara /admin, /admin redirige a la primera ruta', () => {
  const files = panelSite();
  const declared = {
    'src/pages/admin/ClientList.tsx': { routes: ['/admin/Mal Escrita'], access: 'admin' },
    'src/pages/admin/ClientForm.tsx': { routes: ['/admin/formulario'], access: 'admin' },
  };
  const { code, routes } = assembleApp(files, { accounts: true, routes: declared });
  assert.ok(routes.some((r) => r.route === '/admin/client-list'));
  assert.ok(routes.some((r) => r.route === '/admin/formulario'));
  assert.doesNotMatch(code, /Navigate/);      // Dashboard cae a /admin por nombre: no hace falta redirección
  const noIndex = panelSite();
  noIndex.delete('src/pages/admin/Dashboard.tsx');
  const r2 = assembleApp(noIndex, { accounts: true, routes: DECLARED });
  assert.match(r2.code, /<Route path="\/admin" element=\{<Navigate to="\/admin\/clientes" replace \/>\} \/>/);
  assert.ok(r2.routes.some((r) => r.route === '/admin' && r.redirect));
});

test('el acceso declarado manda sobre la carpeta: una página suelta marcada admin se monta bajo el guardia', () => {
  const files = base({ 'src/pages/Reportes.tsx': page('Reportes') });
  const open = assembleApp(files, { accounts: true, routes: { 'src/pages/Reportes.tsx': { routes: ['/admin/reportes'], access: 'admin' } } });
  assert.match(open.code, /<RequireRole allow=\{\['admin'\]\} \/>/);
  assert.ok(open.routes.some((r) => r.route === '/admin/reportes' && r.access === 'admin'));
  assert.doesNotMatch(open.code, /path="reportes"/);
  // Sin el módulo de cuentas no se monta de ninguna manera.
  const none = assembleApp(files, { accounts: false, routes: { 'src/pages/Reportes.tsx': { routes: ['/admin/reportes'], access: 'admin' } } });
  assert.deepEqual(none.skipped, [{ file: 'src/pages/Reportes.tsx', reason: 'panel-sin-cuentas' }]);
});

test('el App.tsx con el panel declarado (con :id y redirección) compila con el compilador real', async () => {
  const site = panelSite();
  site.delete('src/pages/admin/Dashboard.tsx');
  const files = materializeModules(site, MODULES, MODULE_MANIFEST_PATH, { allowed: new Set(['auth']), init: true }).files;
  files.set('src/lib/supabase.ts', 'export const supabase: any = null;\n');
  files.set('src/App.tsx', assembleApp(files, { accounts: true, routes: DECLARED }).code);
  const r = await compileFiles(Object.fromEntries(files));
  assert.equal(r.error, undefined, r.error);
});

test('la nota SITE ROUTES y el ensamblador coinciden, también en las rutas de respaldo (sin declarar)', () => {
  const files = panelSite({ 'src/pages/NosotrosPage.tsx': page('NosotrosPage') });
  const { routes } = assembleApp(files, { accounts: true });
  for (const file of ['src/pages/admin/Dashboard.tsx', 'src/pages/admin/ClientList.tsx', 'src/pages/admin/ClientForm.tsx', 'src/pages/NosotrosPage.tsx']) {
    const mounted = routes.filter((r) => r.file === file && !r.redirect).map((r) => r.route);
    assert.deepEqual(routesForFile(file, {}), mounted, file);
  }
});
