/**
 * appAssembler — Wyrd arma src/App.tsx sin IA (Bloque B, 2026-10-20).
 *
 * Sólo en proyectos armados por Wyrd (los que tienen src/modules/manifest.json;
 * ver moduleMaterialize.js). Lo que escribe la IA son las páginas; el tablero
 * que las conecta lo escribe esto, así que una ruta repetida, una página sin
 * `export default` o un panel sin guardia no pueden llegar al sitio.
 *
 *  - La ruta de cada página la DECLARA EL PLAN (campo `route` / `routes` + `access`
 *    en el paso que la crea; se guarda en el manifiesto). Sin declaración, el nombre
 *    del archivo en minúsculas con guiones y sin el sufijo "Page".
 *  - `/` es Index, y el 404 (NotFound) queda siempre al final.
 *  - Cada página, salvo Index, se carga con React.lazy.
 *  - Una página con acceso `admin` o `cliente` (declarado, o por vivir en
 *    src/pages/admin|cliente) sólo se monta bajo su guardia (RequireRole), con rutas
 *    como `/admin/clientes/editar/:id`; sin el módulo de cuentas NO se monta.
 *  - Proveedores y guardias salen de lo que Wyrd instaló (el manifiesto de
 *    módulos), no de buscar nombres en el código.
 */

import { siteLangOf } from './routeLocale.js';
const PAGE = /^src\/pages\/([^/]+)\.tsx$/;
const PANEL_PAGE = /^src\/pages\/(admin|cliente)\/([^/]+)\.tsx$/;
const PANEL_INDEX = /^(admin|cliente)?(index|dashboard|resumen|panel|home|inicio)$/i;
const RESERVED = new Set(['login', 'reset-password', 'admin', 'cliente']);
const HAS_DEFAULT_EXPORT = /export\s+default\b|export\s*\{[^}]*\bas\s+default\b/;
const PUBLIC_ROUTE = /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ROLES = ['admin', 'cliente'];
const panelRoute = (role) => new RegExp(`^/${role}(?:/(?:[a-z0-9]+(?:-[a-z0-9]+)*|:[A-Za-z][A-Za-z0-9]*))*$`);

/** "Reseñas" → "resenas"; "AboutUs" → "about-us". */
export function routeSegment(base) {
  return String(base)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Ruta de respaldo por el nombre del archivo, sin el sufijo "Page" que la IA suele añadir (NosotrosPage → nosotros). */
function derivedSegment(base) {
  return routeSegment(String(base).replace(/Page$/, '') || base);
}

/** 6E-F · Y5: ¿App.tsx monta de verdad un panel (una ruta bajo RequireRole)? Importarlo sin usarlo no cuenta. */
export function panelRouteExists(appSource) {
  return /<RequireRole\s+allow=/.test(String(appSource ?? ''));
}

/**
 * Lo que el plan declaró para una página, en una forma única. Acepta lo que guarda el
 * manifiesto: un texto ("/nosotros"), una lista, o `{ routes, access }`.
 * @returns {{ routes: string[], access: 'public'|'admin'|'cliente'|null }}
 */
export function normalizeDeclared(value) {
  if (typeof value === 'string') return { routes: [value], access: null };
  if (Array.isArray(value)) return { routes: value.filter((r) => typeof r === 'string'), access: null };
  if (value && typeof value === 'object') {
    const list = Array.isArray(value.routes) ? value.routes : typeof value.route === 'string' ? [value.route] : [];
    return { routes: list.filter((r) => typeof r === 'string'), access: ['public', ...ROLES].includes(value.access) ? value.access : null };
  }
  return { routes: [], access: null };
}

/** ¿Es una ruta válida para ese acceso? Pública: una palabra (con guiones). Panel: /admin/… o /cliente/… con :params. */
export function isValidRoute(route, access) {
  return ROLES.includes(access) ? panelRoute(access).test(String(route)) : PUBLIC_ROUTE.test(String(route));
}

/**
 * Ruta pública de una página: la que declaró el plan (si es válida: una sola palabra o varias con guiones,
 * en minúsculas); si no, la que sale del nombre del archivo.
 * @param {string} file  src/pages/X.tsx
 * @param {Record<string,unknown>} [declared]
 */
export function pageRouteFor(file, declared) {
  const d = normalizeDeclared(declared?.[file]).routes.find((r) => PUBLIC_ROUTE.test(r));
  if (d) return d;
  return '/' + derivedSegment(String(file).replace(/^.*\//, '').replace(/\.tsx$/, ''));
}

/** TODAS las rutas de una página (las declaradas válidas, o la de respaldo): para quitar sus enlaces si falla. */
export function routesForFile(file, declared) {
  const d = normalizeDeclared(declared?.[file]);
  const access = d.access ?? PANEL_PAGE.exec(file)?.[1] ?? 'public';
  const ok = d.routes.filter((r) => isValidRoute(r, access));
  if (ok.length > 0) return ok;
  if (ROLES.includes(access)) {
    // Misma regla de respaldo que usa el ensamblador para una página de panel sin ruta declarada.
    const base = String(file).replace(/^.*\//, '').replace(/\.tsx$/, '');
    return [PANEL_INDEX.test(base) ? `/${access}` : `/${access}/${routeSegment(base.replace(new RegExp(`^${access}`, 'i'), '')) || derivedSegment(base)}`];
  }
  return [pageRouteFor(file, declared)];
}

/**
 * El bloque que ven los pasos del Implementer: las rutas del sitio, para que cada enlace use una de ellas.
 * @param {{ route: string, file: string, access?: string }[]} entries
 */
export function siteRoutesNote(entries) {
  const seen = new Set();
  const rows = [];
  for (const e of entries) {
    if (seen.has(e.route)) continue;
    seen.add(e.route);
    const where = e.file.replace(/^src\//, '');
    rows.push(`${e.route}  — ${where}${e.access && e.access !== 'public' ? ` (${e.access} panel: only signed-in ${e.access}s)` : ''}`);
  }
  return 'SITE ROUTES — every internal link, <Link to>, href and navigate() in every page MUST use exactly one of these paths ' +
    '(a ${…} template in the position of a :param is fine); never invent a route:\n' + rows.join('\n');
}

/** Nombre legible para los avisos ("SobreNosotros" → "Sobre Nosotros"). */
export function pageTitle(file) {
  const base = String(file).replace(/^.*\//, '').replace(/\.tsx?$/, '');
  return base.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

const SHELL_TEXT = {
  es: { admin: 'Panel de administración', cliente: 'Mi cuenta', home: 'Inicio', site: 'Ir al sitio', out: 'Cerrar sesión' },
  en: { admin: 'Admin panel', cliente: 'My account', home: 'Home', site: 'Back to site', out: 'Sign out' },
};

/** Props del marco del panel: el menú sale de las rutas del rol (una por página, sin parámetros), "Inicio" primero. */
function panelShellProps(role, list, files) {
  const t = SHELL_TEXT[siteLangOf(files).lang] ?? SHELL_TEXT.en;
  const seen = new Set();
  const links = [];
  for (const { route, pg } of list) {
    if (route.includes(':') || seen.has(pg.file)) continue;
    seen.add(pg.file);
    const label = route === '/' + role ? t.home : (pageTitle(pg.file).replace(new RegExp('^' + role + '\\s*', 'i'), '').trim() || pageTitle(pg.file));
    links.push({ to: route, label });
  }
  links.sort((a, b) => (a.to === '/' + role ? -1 : b.to === '/' + role ? 1 : a.to.localeCompare(b.to)));
  return 'title={' + JSON.stringify(t[role]) + '} siteLabel={' + JSON.stringify(t.site) + '} signOutLabel={' + JSON.stringify(t.out) + '} links={' + JSON.stringify(links) + '}';
}

const ident = (base) => base.replace(/[^A-Za-z0-9]/g, '') || 'Page';

/** La ruta de la zona de un rol creado por el dueño: su id con guiones (el login lleva a la misma, módulo de cuentas 2.2.0). */
export const roleSegment = (rol) => String(rol).replace(/_/g, '-');
const ROLE_ID = /^[a-z][a-z0-9_]{1,30}$/;

/** Roles creados por el dueño (manifiesto `rolePanels`: { rol: { nombre, page } }); su zona la escribe rolePanel.js. */
function rolePanelsOf(files) {
  try {
    const m = JSON.parse(files.get('src/modules/manifest.json'));
    return m?.rolePanels && typeof m.rolePanels === 'object' && !Array.isArray(m.rolePanels) ? m.rolePanels : {};
  } catch {
    return {};
  }
}

/**
 * @param {Map<string,string>} files  estado final del proyecto
 * @param {{ accounts: boolean, routes?: Record<string,unknown> }} opts
 *   `accounts`: el módulo de cuentas está instalado; `routes`: lo que declaró el plan para cada página
 * @returns {{ code: string, routes: {route:string,file:string,access:string}[], skipped: {file:string, reason:string}[] }}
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

  // Cada página, en orden alfabético estable, con su acceso (declarado o por carpeta).
  const taken = new Set(accounts ? RESERVED : ROLES);
  const pages = [];
  const panels = { admin: [], cliente: [] };
  for (const p of [...files.keys()].sort()) {
    const top = PAGE.exec(p);
    const inFolder = PANEL_PAGE.exec(p);
    if (!top && !inFolder) continue;
    if (top && (top[1] === 'Index' || top[1] === 'NotFound')) continue;
    const base = top ? top[1] : inFolder[2];
    const decl = normalizeDeclared(declared?.[p]);
    const access = ROLES.includes(decl.access) ? decl.access : inFolder ? inFolder[1] : 'public';
    if (!goodPage(p)) continue;
    if (access === 'public') {
      // La ruta que declaró el plan manda; si no vale o ya está tomada, la del nombre del archivo.
      let seg = pageRouteFor(p, declared).slice(1);
      if (decl.routes.length > 0 && taken.has(seg)) seg = derivedSegment(base);
      if (!seg || taken.has(seg)) { skipped.push({ file: p, reason: 'ruta-repetida' }); continue; }
      taken.add(seg);
      pages.push({ file: p, route: '/' + seg, name: 'Page' + ident(base) });
    } else if (!accounts) {
      skipped.push({ file: p, reason: 'panel-sin-cuentas' });
    } else {
      panels[access].push({ file: p, base, decl, name: 'Panel' + ident(access) + ident(base) });
    }
  }

  // Rutas de cada página de panel: las declaradas que valen; si no, las del nombre del archivo.
  const panelRoutes = { admin: [], cliente: [] }; // { route, pg }
  const redirects = [];
  for (const role of ROLES) {
    const used = new Set();
    const add = (pg, route) => { used.add(route); panelRoutes[role].push({ route, pg }); };
    for (const pg of panels[role]) {
      const wanted = pg.decl.routes.filter((r) => isValidRoute(r, role) && !used.has(r));
      if (wanted.length > 0) { wanted.forEach((r) => add(pg, r)); continue; }
      const fallback = PANEL_INDEX.test(pg.base)
        ? `/${role}`
        : `/${role}/${routeSegment(pg.base.replace(new RegExp(`^${role}`, 'i'), '')) || derivedSegment(pg.base)}`;
      if (used.has(fallback)) { skipped.push({ file: pg.file, reason: 'ruta-repetida' }); continue; }
      add(pg, fallback);
    }
    // /admin y /cliente siempre existen: si ninguna página los declaró, llevan a la primera ruta sin parámetros.
    if (panelRoutes[role].length > 0 && !used.has(`/${role}`)) {
      // La más corta sin parámetros (la lista, no "nuevo"); si todas llevan parámetros, la primera.
      const plain = panelRoutes[role].filter((x) => !x.route.includes(':'));
      const first = [...plain].sort((a, b) => a.route.split('/').length - b.route.split('/').length)[0] ?? panelRoutes[role][0];
      redirects.push({ role, to: first.route });
    }
  }

  // Zonas de los roles creados por el dueño: una página por rol, ruta `/<rol>`, guardia propia. Una ruta tomada la deja fuera.
  const zones = [];
  if (accounts) {
    for (const [rol, rec] of Object.entries(rolePanelsOf(files)).sort(([a], [b]) => a.localeCompare(b))) {
      const page = rec?.page;
      const seg = roleSegment(rol);
      if (!ROLE_ID.test(rol) || ROLES.includes(rol) || typeof page !== 'string' || !hasFile(page) || !goodPage(page)) continue;
      if (taken.has(seg)) { skipped.push({ file: page, reason: 'ruta-repetida' }); continue; }
      taken.add(seg);
      // El id del rol ya es [a-z0-9_]: 'Zone_<rol>' es un identificador válido y distinto por rol.
      zones.push({ rol, seg, page, name: 'Zone_' + rol, nombre: typeof rec.nombre === 'string' && rec.nombre.trim() ? rec.nombre : rol });
    }
  }

  const lines = [];
  const imports = [];
  const lazy = [];
  const usesNavigate = redirects.length > 0;
  imports.push("import { lazy, Suspense } from 'react';");
  imports.push(`import { BrowserRouter, Routes, Route${usesNavigate ? ', Navigate' : ''} } from 'react-router-dom';`);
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
  for (const role of ROLES) {
    for (const pg of panels[role]) lazy.push(`const ${pg.name} = lazy(() => import('${rel(pg.file)}'));`);
    if (panelRoutes[role].length > 0 && hasFile(layoutOf[role])) imports.push(`import { ${layoutName[role]} } from '${rel(layoutOf[role])}';`);
  }
  // Sin layout propio de la IA, el panel usa el marco del módulo (menú del panel + cerrar sesión).
  if (accounts && (zones.length > 0 || ROLES.some((role) => panelRoutes[role].length > 0 && !hasFile(layoutOf[role])))) imports.push("import { PanelLayout } from './modules/accounts/PanelLayout';");
  for (const z of zones) lazy.push(`const ${z.name} = lazy(() => import('${rel(z.page)}'));`);

  const routes = [];
  // Con Layout las rutas cuelgan de "/" (relativas); sin él, absolutas.
  const at = (segment) => (hasLayout ? segment : '/' + segment);
  const open = [];
  if (hasIndex) { open.push(hasLayout ? '<Route index element={<Index />} />' : '<Route path="/" element={<Index />} />'); routes.push({ route: '/', file: 'src/pages/Index.tsx', access: 'public' }); }
  for (const pg of pages) { open.push(`<Route path="${at(pg.route.slice(1))}" element={<${pg.name} />} />`); routes.push({ route: pg.route, file: pg.file, access: 'public' }); }
  if (accounts) {
    open.push(`<Route path="${at('login')}" element={<LoginPage />} />`);
    open.push(`<Route path="${at('reset-password')}" element={<ResetPassword />} />`);
    routes.push({ route: '/login', file: 'src/modules/accounts/LoginPage.tsx', access: 'public' }, { route: '/reset-password', file: 'src/modules/accounts/ResetPassword.tsx', access: 'public' });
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

  // Los paneles viven fuera del Layout público (sin menú ni pie del sitio), bajo su guardia.
  for (const role of ROLES) {
    const list = panelRoutes[role];
    if (list.length === 0) continue;
    const withLayout = hasFile(layoutOf[role]);
    const pad = '            ';
    body.push(`        <Route element={<RequireRole allow={['${role}']} />}>`);
    body.push(withLayout ? `          <Route element={<${layoutName[role]} />}>` : `          <Route element={<PanelLayout ${panelShellProps(role, list, files)} />}>`);
    for (const { route, pg } of list) {
      body.push(`${pad}<Route path="${route}" element={<${pg.name} />} />`);
      routes.push({ route, file: pg.file, access: role });
    }
    for (const rd of redirects.filter((x) => x.role === role)) {
      body.push(`${pad}<Route path="/${role}" element={<Navigate to="${rd.to}" replace />} />`);
      // `redirect`: no es una ruta declarada por el plan, no se guarda en el manifiesto.
      routes.push({ route: `/${role}`, file: list.find((x) => x.route === rd.to).pg.file, access: role, redirect: true });
    }
    body.push('          </Route>');
    body.push('        </Route>');
  }

  // Cada zona de rol: fuera del Layout público, bajo la guardia de ESE rol (no del admin: sus funciones comprueban el rol).
  for (const z of zones) {
    const t = SHELL_TEXT[siteLangOf(files).lang] ?? SHELL_TEXT.en;
    const shell = 'title={' + JSON.stringify(z.nombre) + '} siteLabel={' + JSON.stringify(t.site) + '} signOutLabel={' + JSON.stringify(t.out) + '} links={' + JSON.stringify([{ to: '/' + z.seg, label: z.nombre }]) + '}';
    body.push(`        <Route element={<RequireRole allow={['${z.rol}']} />}>`);
    body.push(`          <Route element={<PanelLayout ${shell} />}>`);
    body.push(`            <Route path="/${z.seg}" element={<${z.name} />} />`);
    body.push('          </Route>');
    body.push('        </Route>');
    // `redirect`: lo arma rolePanel.js desde el manifiesto (`rolePanels`); no es una ruta declarada por el plan.
    routes.push({ route: '/' + z.seg, file: z.page, access: z.rol, redirect: true });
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
