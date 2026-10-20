/**
 * appAssembler — Wyrd arma src/App.tsx sin IA (Bloque B, 2026-10-20).
 *
 * Sólo en proyectos armados por Wyrd (los que tienen src/modules/manifest.json;
 * ver moduleMaterialize.js). Lo que escribe la IA son las páginas; el tablero
 * que las conecta lo escribe esto, así que una ruta repetida, una página sin
 * `export default` o un panel sin guardia no pueden llegar al sitio.
 *
 *  - Ruta de una página = su nombre de archivo en minúsculas con guiones
 *    (`SobreNosotros.tsx` → `/sobre-nosotros`). Es la convención que se le dice
 *    a la IA; `findBrokenLinks` revisa que el menú y el pie la cumplan.
 *  - `/` es Index, y el 404 (NotFound) queda siempre al final.
 *  - Cada página, salvo Index, se carga con React.lazy.
 *  - Las páginas de src/pages/admin/ y src/pages/cliente/ sólo se montan bajo
 *    su guardia (RequireRole); sin el módulo de cuentas instalado NO se montan.
 *  - Proveedores y guardias salen de lo que Wyrd instaló (el manifiesto de
 *    módulos), no de buscar nombres en el código.
 */

const PAGE = /^src\/pages\/([^/]+)\.tsx$/;
const PANEL_PAGE = /^src\/pages\/(admin|cliente)\/([^/]+)\.tsx$/;
const PANEL_INDEX = /^(admin|cliente)?(index|dashboard|resumen|panel|home|inicio)$/i;
const RESERVED = new Set(['login', 'reset-password', 'admin', 'cliente']);
const HAS_DEFAULT_EXPORT = /export\s+default\b|export\s*\{[^}]*\bas\s+default\b/;

/** "Reseñas" → "resenas"; "AboutUs" → "about-us". */
export function routeSegment(base) {
  return String(base)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

const VALID_ROUTE = /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Ruta de respaldo por el nombre del archivo, sin el sufijo "Page" que la IA suele añadir (NosotrosPage → nosotros). */
function derivedSegment(base) {
  return routeSegment(String(base).replace(/Page$/, '') || base);
}

/**
 * Ruta de una página: la que declaró el plan (si es válida: una sola palabra o varias con guiones, en minúsculas);
 * si no, la que sale del nombre del archivo.
 * @param {string} file  src/pages/X.tsx
 * @param {Record<string,string>} [declared]
 */
export function pageRouteFor(file, declared) {
  const d = declared?.[file];
  if (typeof d === 'string' && VALID_ROUTE.test(d)) return d;
  return '/' + derivedSegment(String(file).replace(/^.*\//, '').replace(/\.tsx$/, ''));
}

/** Nombre legible para los avisos ("SobreNosotros" → "Sobre Nosotros"). */
export function pageTitle(file) {
  const base = String(file).replace(/^.*\//, '').replace(/\.tsx?$/, '');
  return base.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

const ident = (base) => base.replace(/[^A-Za-z0-9]/g, '') || 'Page';

/**
 * @param {Map<string,string>} files  estado final del proyecto
 * @param {{ accounts: boolean, routes?: Record<string,string> }} opts
 *   `accounts`: el módulo de cuentas está instalado; `routes`: la ruta que declaró el plan para cada página
 * @returns {{ code: string, routes: {route:string,file:string}[], skipped: {file:string, reason:string}[] }}
 */
export function assembleApp(files, { accounts, routes: declared }) {
  const skipped = [];
  const hasFile = (p) => typeof files.get(p) === 'string';
  const goodPage = (p) => {
    if (HAS_DEFAULT_EXPORT.test(files.get(p))) return true;
    skipped.push({ file: p, reason: 'sin-export-default' });
    return false;
  };

  const hasIndex = hasFile('src/pages/Index.tsx');
  const hasNotFound = hasFile('src/pages/NotFound.tsx');
  const hasLayout = hasFile('src/components/layout/Layout.tsx');

  // Páginas públicas, en orden alfabético estable.
  const taken = new Set(accounts ? RESERVED : ['admin', 'cliente']);
  const pages = [];
  for (const p of [...files.keys()].sort()) {
    const m = PAGE.exec(p);
    if (!m || m[1] === 'Index' || m[1] === 'NotFound' || !goodPage(p)) continue;
    // La ruta que declaró el plan manda; si no vale o ya está tomada, la del nombre del archivo.
    let seg = pageRouteFor(p, declared).slice(1);
    if (declared?.[p] && taken.has(seg)) seg = derivedSegment(m[1]);
    if (!seg || taken.has(seg)) { skipped.push({ file: p, reason: 'ruta-repetida' }); continue; }
    taken.add(seg);
    pages.push({ file: p, route: '/' + seg, name: 'Page' + ident(m[1]) });
  }

  // Paneles: sólo con su guardia.
  const panels = { admin: [], cliente: [] };
  for (const p of [...files.keys()].sort()) {
    const m = PANEL_PAGE.exec(p);
    if (!m || !goodPage(p)) continue;
    if (!accounts) { skipped.push({ file: p, reason: 'panel-sin-cuentas' }); continue; }
    panels[m[1]].push({ file: p, base: m[2], name: 'Panel' + ident(m[1]) + ident(m[2]) });
  }

  const lines = [];
  const imports = [];
  const lazy = [];
  imports.push("import { lazy, Suspense } from 'react';");
  imports.push("import { BrowserRouter, Routes, Route } from 'react-router-dom';");
  if (hasLayout) imports.push("import Layout from './components/layout/Layout';");
  if (hasIndex) imports.push("import Index from './pages/Index';");
  if (hasNotFound) imports.push("import NotFound from './pages/NotFound';");
  if (accounts) {
    imports.push("import { AuthProvider } from './modules/accounts/AuthContext';");
    imports.push("import { RequireRole } from './modules/accounts/RequireRole';");
  }
  const rel = (p) => './' + p.replace(/^src\//, '').replace(/\.tsx$/, '');
  for (const pg of pages) lazy.push(`const ${pg.name} = lazy(() => import('${rel(pg.file)}'));`);
  if (accounts) {
    lazy.push("const LoginPage = lazy(() => import('./modules/accounts/LoginPage'));");
    lazy.push("const ResetPassword = lazy(() => import('./modules/accounts/ResetPassword'));");
  }
  const layoutOf = { admin: 'src/components/admin/AdminLayout.tsx', cliente: 'src/components/cliente/ClienteLayout.tsx' };
  const layoutName = { admin: 'AdminLayout', cliente: 'ClienteLayout' };
  for (const kind of ['admin', 'cliente']) {
    for (const pg of panels[kind]) lazy.push(`const ${pg.name} = lazy(() => import('${rel(pg.file)}'));`);
    if (panels[kind].length > 0 && hasFile(layoutOf[kind])) imports.push(`import { ${layoutName[kind]} } from '${rel(layoutOf[kind])}';`);
  }

  const routes = [];
  // Con Layout las rutas cuelgan de "/" (relativas); sin él, absolutas.
  const at = (segment) => (hasLayout ? segment : '/' + segment);
  const open = [];
  if (hasIndex) { open.push(hasLayout ? '<Route index element={<Index />} />' : '<Route path="/" element={<Index />} />'); routes.push({ route: '/', file: 'src/pages/Index.tsx' }); }
  for (const pg of pages) { open.push(`<Route path="${at(pg.route.slice(1))}" element={<${pg.name} />} />`); routes.push({ route: pg.route, file: pg.file }); }
  if (accounts) {
    open.push(`<Route path="${at('login')}" element={<LoginPage />} />`);
    open.push(`<Route path="${at('reset-password')}" element={<ResetPassword />} />`);
    routes.push({ route: '/login', file: 'src/modules/accounts/LoginPage.tsx' }, { route: '/reset-password', file: 'src/modules/accounts/ResetPassword.tsx' });
  }
  if (hasNotFound) open.push('<Route path="*" element={<NotFound />} />');

  const body = [];
  if (hasLayout) {
    body.push('        <Route path="/" element={<Layout />}>');
    for (const r of open) body.push('          ' + r);
    body.push('        </Route>');
  } else {
    for (const r of open) body.push('        ' + r);
  }

  // Los paneles viven fuera del Layout público (sin menú ni pie del sitio).
  for (const kind of ['admin', 'cliente']) {
    const list = panels[kind];
    if (list.length === 0) continue;
    const idx = list.find((pg) => PANEL_INDEX.test(pg.base)) ?? list[0];
    const wrapOpen = hasFile(layoutOf[kind]) ? `<Route path="/${kind}" element={<${layoutName[kind]} />}>` : `<Route path="/${kind}">`;
    body.push(`        <Route element={<RequireRole allow={['${kind}']} />}>`);
    body.push(`          ${wrapOpen}`);
    body.push(`            <Route index element={<${idx.name} />} />`);
    routes.push({ route: `/${kind}`, file: idx.file });
    for (const pg of list) {
      if (pg === idx) continue;
      const seg = routeSegment(pg.base.replace(new RegExp(`^${kind}`, 'i'), '')) || routeSegment(pg.base);
      body.push(`            <Route path="${seg}" element={<${pg.name} />} />`);
      routes.push({ route: `/${kind}/${seg}`, file: pg.file });
    }
    body.push('          </Route>');
    body.push('        </Route>');
  }

  const tree = [
    '    <BrowserRouter>',
    '      <Suspense fallback={<div className="min-h-[40vh]" />}>',
    '      <Routes>',
    ...body,
    '      </Routes>',
    '      </Suspense>',
    '    </BrowserRouter>',
  ];
  const wrapped = accounts ? ['    <AuthProvider>', ...tree.map((l) => '  ' + l), '    </AuthProvider>'] : tree;

  lines.push('// Este archivo lo escribe Wyrd (no la IA) a partir de las páginas del proyecto.');
  lines.push(...imports, '', ...lazy, '', 'function App() {', '  return (', ...wrapped, '  );', '}', '', 'export default App;', '');
  return { code: lines.join('\n'), routes, skipped };
}

// ---------------------------------------------------------------------------
// Enlaces del menú y del pie a rutas que no existen
// ---------------------------------------------------------------------------

const LINK_FILES = ['src/components/layout/Header.tsx', 'src/components/layout/Footer.tsx'];
const ATTR_RE = /\b(?:to|href)=(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\})/g;
const PROP_RE = /\b(?:to|href|path|url|link)\s*:\s*(?:"([^"]*)"|'([^']*)')/g;

/** Ruta interna de un destino, o null si no es una ruta (ancla, externo, mailto…). */
function internalPath(target) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//')) return null;
  const p = target.split(/[?#]/)[0];
  // Archivos (/menu.pdf, /logo.svg) y /api/ no son páginas: nunca se quitan.
  if (/\.[a-z0-9]{2,5}$/i.test(p) || p.startsWith('/api/')) return null;
  return p === '' ? '/' : p.replace(/\/+$/, '') || '/';
}

const compact = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
/** Misma ruta con otra grafía: sin guiones ni mayúsculas ni el sufijo "page" ("/nosotros" ↔ "/nosotros-page"). */
const sameRoute = (s) => compact(s).replace(/page$/, '');

/**
 * Enlaces del menú/pie que van a una ruta que el sitio no tiene. Nunca toca
 * anclas (`/#panes`, `#panes`), enlaces externos, mailto ni tel.
 * @param {Map<string,string>} files
 * @param {{route:string}[]} routes
 * @returns {{ file: string, target: string, path: string, fix: string | null }[]}
 */
export function findBrokenLinks(files, routes) {
  const known = new Set(routes.map((r) => r.route));
  // Sólo vale si UNA ruta coincide: con dos candidatas no se adivina.
  const byCompact = new Map();
  for (const r of routes) {
    const key = sameRoute(r.route);
    byCompact.set(key, byCompact.has(key) ? null : r.route);
  }
  const broken = [];
  for (const file of LINK_FILES) {
    const src = files.get(file);
    if (typeof src !== 'string') continue;
    const seen = new Set();
    for (const re of [ATTR_RE, PROP_RE]) {
      for (const m of src.matchAll(re)) {
        const target = m[1] ?? m[2] ?? m[3] ?? m[4];
        const path = internalPath(target);
        if (!path || known.has(path) || [...known].some((k) => k !== '/' && path.startsWith(k + '/'))) continue;
        if (seen.has(target)) continue;
        seen.add(target);
        // "/aboutus" ↔ "/about-us": misma ruta con otra grafía → se corrige en vez de quitar.
        broken.push({ file, target, path, fix: byCompact.get(sameRoute(path)) ?? null });
      }
    }
  }
  return broken;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Arregla los enlaces rotos del menú y del pie. Devuelve sólo los archivos que cambian.
 *  - Quitar: SÓLO los que apuntan a una página que Wyrd registró como fallida (`failedRoutes`).
 *  - Un enlace a una ruta que no existe, sin página fallida detrás, NUNCA se borra: si una sola
 *    ruta real coincide ("/nosotros" ↔ "/nosotros-page") se conecta con ella; si no, se reporta
 *    en `unresolved` y se queda como está. Borrar navegación que funcionaba es peor.
 * @param {string[]} [failedRoutes] rutas de las páginas que fallaron, p. ej. ['/guias']
 * @returns {{ files: Map<string,string>, removed: string[], fixed: string[], unresolved: { file: string, target: string }[] }}
 */
export function repairLinks(files, routes, failedRoutes = []) {
  const out = new Map();
  const removed = [];
  const fixed = [];
  const unresolved = [];
  const isFailed = (path) => failedRoutes.some((r) => path === r || path.startsWith(r + '/'));
  for (const b of findBrokenLinks(files, routes)) {
    let src = out.get(b.file) ?? files.get(b.file);
    const lit = escapeRe(b.target);
    if (!isFailed(b.path) && !b.fix) { unresolved.push({ file: b.file, target: b.target }); continue; }
    if (!isFailed(b.path) && b.fix) {
      const next = src.replace(new RegExp(`((?:to|href|path|url|link)\\s*[=:]\\s*\\{?\\s*["'])${lit}(["'])`, 'g'), `$1${b.fix}$2`);
      if (next !== src) { out.set(b.file, next); fixed.push(`${b.target} → ${b.fix}`); }
      continue;
    }
    const q = `(?:"${lit}"|'${lit}'|\\{\\s*(?:"${lit}"|'${lit}')\\s*\\})`;
    // <li><Link to="/x">…</Link></li> | <Link to="/x">…</Link> | <a href="/x" … />
    const el = `<(Link|NavLink|a)\\b[^<>]*?\\b(?:to|href)=${q}[^<>]*?(?:/>|>[\\s\\S]*?</\\1>)`;
    let next = src.replace(new RegExp(`<li\\b[^<>]*>\\s*${el}\\s*</li>\\s*`, 'g'), '');
    next = next.replace(new RegExp(`${el}\\s*`, 'g'), '');
    // { label: '…', href: '/x' },
    const quoted = `(?:"${lit}"|'${lit}')`;
    next = next.replace(new RegExp(`\\{[^{}]*?\\b(?:to|href|path|url|link)\\s*:\\s*${quoted}[^{}]*\\}\\s*,?\\s*`, 'g'), '');
    if (next !== src) { out.set(b.file, next); removed.push(b.target); }
  }
  return { files: out, removed, fixed, unresolved };
}
