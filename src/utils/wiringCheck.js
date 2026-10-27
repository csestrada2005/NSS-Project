/**
 * wiringCheck — nada queda sin conectar (2026-10-27, regla de Samuel para el bloque 6B): si una página existe y está en la tabla
 * de rutas, algún enlace tiene que llevar a ella, salvo que el dueño haya pedido claramente que quede oculta. Código con lógica,
 * sin IA: se cruzan las rutas que arma appAssembler.js con TODOS los enlaces del código (collectLinks: `to=`, `href=`, `navigate()`,
 * `{ to: '…' }`) y, a lo que quede huérfano, se le agrega un enlace en el menú (el mismo mecanismo que el «Acceso»).
 *
 *  - Páginas públicas (src/pages/*.tsx): sin ningún enlace entrante → enlace en el menú del sitio.
 *  - Páginas de un panel con marco PROPIO (AdminLayout / ClienteLayout que escribió la IA): sin enlace entrante → enlace en ese marco.
 *    El marco de Wyrd (PanelLayout) arma su menú solo desde las rutas, y la zona de un rol se alcanza por /login: no se tocan.
 *  - Rutas con :parámetro, redirecciones, login, reset-password, NotFound y Index no cuentan como huérfanas.
 *  - Lo que no se pueda conectar (el menú no tiene dónde poner un enlace) se devuelve en `missed` para decirlo en el chat: nunca
 *    se queda callado.
 * Idempotente: tras agregar el enlace, ya no es huérfana.
 */
import { collectLinks } from './linkAudit.js';
import { addMenuLink } from './accessLinks.js';

const HEADER = 'src/components/layout/Header.tsx';
const SCAN = /^src\/.+\.(?:tsx|jsx|ts|js)$/;
const SKIP = /^src\/(?:modules|kits|components\/(?:ui|motion))\/|\.test\./;
const OWN_LAYOUT = { admin: 'src/components/admin/AdminLayout.tsx', cliente: 'src/components/cliente/ClienteLayout.tsx' };

/** «/sobre-nosotros» → «Sobre nosotros». */
export const labelOfRoute = (route) => {
  const t = (String(route).split('/').filter(Boolean).pop() ?? '').replace(/-/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Rutas a las que llega algún enlace del código del sitio. */
export function linkedRoutes(files) {
  const out = new Set();
  for (const [path, src] of files) {
    if (!SCAN.test(path) || SKIP.test(path) || typeof src !== 'string') continue;
    for (const l of collectLinks(path, src)) out.add(l.path);
  }
  return out;
}

/**
 * @param {Map<string,string>} files el proyecto (ya con App.tsx armado)
 * @param {{ route: string, file: string, access: string, redirect?: boolean }[]} routes la tabla de rutas de appAssembler
 * @returns {{ files: Map<string,string>, linked: { route: string, label: string, in: string }[], missed: string[] }} sólo los archivos que cambian
 */
export function connectOrphans(files, routes) {
  const inbound = linkedRoutes(files);
  const out = new Map();
  const linked = [];
  const missed = [];
  const current = (path) => out.get(path) ?? files.get(path);
  for (const r of routes) {
    if (r.redirect || r.route === '/' || r.route.includes(':') || inbound.has(r.route)) continue;
    let target = null;
    if (r.access === 'public') {
      if (!/^src\/pages\/(?!NotFound\.)[^/]+\.tsx$/.test(r.file)) continue; // login, reset-password: de los módulos
      target = HEADER;
    } else if (OWN_LAYOUT[r.access] && typeof files.get(OWN_LAYOUT[r.access]) === 'string') {
      target = OWN_LAYOUT[r.access];
    } else continue;
    const label = labelOfRoute(r.route);
    const next = typeof current(target) === 'string' ? addMenuLink(current(target), label, r.route) : null;
    if (!next) { missed.push(r.route); continue; }
    out.set(target, next);
    inbound.add(r.route);
    linked.push({ route: r.route, label, in: target });
  }
  return { files: out, linked, missed };
}
