/**
 * linkAudit — revisión ESTÁTICA de los enlaces internos contra la tabla de rutas (2026-10-20).
 * Sin modelo, sin red. Lee todo el código de src/ (no los módulos de Wyrd ni los kits):
 * `to=`/`href=`, `navigate(...)` y objetos `{ to: '/x' }`, también en plantillas de texto
 * (`/admin/clientes/editar/${id}`).
 *
 * La comparación usa la lógica de coincidencia de React Router: un `:param` de la tabla
 * acepta cualquier segmento, y un `${…}` del enlace acepta cualquier segmento de la tabla.
 *
 * Qué se corrige SIN IA (sólo lo inequívoco — conectar un enlace con la página equivocada
 * esconde el error, justo lo contrario de lo que se quiere):
 *  - la misma ruta con otra grafía (guiones, mayúsculas, sufijo "page") si UNA sola ruta coincide;
 *  - la única ruta hermana bajo el mismo prefijo (/admin/x → la única otra ruta de /admin/*);
 *  - la TABLA, cuando 2 o más archivos apuntan a la misma ruta que no existe y UNA sola ruta
 *    de la tabla (sin ningún enlace que llegue a ella) tiene su misma forma: es más barato
 *    y más seguro cambiar una entrada de la tabla que editar varios archivos.
 * Cualquier duda va a la reparación con IA. Las rutas armadas en tiempo de ejecución (que
 * no se pueden leer del código) se saltan: para ésas está la revisión visual (D2).
 */

const SKIP = /^src\/(modules|kits|components\/(ui|motion))\//;
const QUOTED = '(["\'`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1';
const PATTERNS = [
  new RegExp(`\\b(?:to|href)=\\{?\\s*${QUOTED}`, 'g'),
  new RegExp(`\\bnavigate\\(\\s*${QUOTED}`, 'g'),
  new RegExp(`\\b(?:to|href|link|url)\\s*:\\s*${QUOTED}`, 'g'),
];
const MARK = ':x';

const segs = (p) => String(p).split('/').filter(Boolean);

/** Ruta interna de un destino (ya con los ${…} como segmentos dinámicos), o null. */
function internalPath(target) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//')) return null;
  const p = target.split(/[?#]/)[0];
  if (/\.[a-z0-9]{2,5}$/i.test(p) || p.startsWith('/api/')) return null;
  return p === '' ? '/' : p.replace(/\/+$/, '') || '/';
}

/**
 * ¿La ruta de la tabla (`pattern`) acepta este camino? Misma lógica que matchPath de React Router
 * para `:param` y `*`; además, un segmento dinámico del enlace (`:x` por un `${…}`) acepta lo que sea.
 */
export function matchRoute(pattern, path) {
  const ps = segs(pattern);
  const xs = segs(path);
  for (let i = 0; i < ps.length; i += 1) {
    if (ps[i] === '*') return true;
    if (i >= xs.length) return false;
    if (ps[i].startsWith(':') || xs[i].startsWith(':')) continue;
    if (ps[i].toLowerCase() !== xs[i].toLowerCase()) return false;
  }
  return ps.length === xs.length;
}

const lineOf = (src, index) => src.slice(0, index).split('\n').length;

/**
 * Los enlaces internos de un archivo.
 * @returns {{ file: string, line: number, start: number, body: string, target: string, path: string, dynamic: boolean }[]}
 */
export function collectLinks(file, src) {
  const out = [];
  const seen = new Set();
  for (const re of PATTERNS) {
    re.lastIndex = 0;
    for (const m of src.matchAll(re)) {
      const quote = m[1];
      const body = m[2];
      const start = m.index + m[0].length - 1 - body.length;
      if (seen.has(start)) continue;
      seen.add(start);
      const dynamic = quote === '`' && body.includes('${');
      const target = dynamic ? body.replace(/\$\{[^}]*\}/g, MARK) : body;
      const path = internalPath(target);
      if (!path) continue;
      out.push({ file, line: lineOf(src, start), start, body, target, path, dynamic });
    }
  }
  return out;
}

/** Forma de una ruta para compararla "con otra grafía": parámetros como :p, el resto sin guiones ni "page". */
const shapeKey = (route) => segs(route).map((s) => (s.startsWith(':') ? ':p' : s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/page$/, ''))).join('/');

/**
 * @param {Map<string,string>} files
 * @param {{ route: string, file: string, access?: string }[]} routes la tabla (assembleApp)
 * @returns {{
 *   problems: { file: string, line: number, target: string, path: string, start: number, body: string, dynamic: boolean }[],
 *   linkFixes: { file: string, start: number, body: string, to: string, why: string }[],
 *   tableFixes: { file: string, from: string, to: string }[],
 *   needsAi: { file: string, line: number, target: string, path: string }[],
 * }}
 */
export function auditLinks(files, routes) {
  const inbound = new Map(routes.map((r) => [r.route, 0]));
  const problems = [];
  for (const [file, src] of files) {
    if (!/^src\/.*\.tsx$/.test(file) || SKIP.test(file) || typeof src !== 'string') continue;
    for (const link of collectLinks(file, src)) {
      const hits = routes.filter((r) => matchRoute(r.route, link.path));
      if (hits.length > 0) { for (const h of hits) inbound.set(h.route, (inbound.get(h.route) ?? 0) + 1); continue; }
      problems.push(link);
    }
  }

  const tableFixes = [];
  const linkFixes = [];
  const needsAi = [];
  const tableTaken = new Set();

  // 1) La TABLA: varios archivos apuntan a la misma ruta inexistente y una sola ruta huérfana tiene su forma.
  const byTarget = new Map();
  for (const p of problems) byTarget.set(p.path, [...(byTarget.get(p.path) ?? []), p]);
  const handled = new Set();
  for (const [path, list] of byTarget) {
    if (new Set(list.map((p) => p.file)).size < 2) continue;
    const want = segs(path);
    const orphans = routes.filter((r) => r.route !== '/' && !r.file.startsWith('src/modules/') && (inbound.get(r.route) ?? 0) === 0
      && !tableTaken.has(r.file)
      && segs(r.route).length === want.length
      && segs(r.route).slice(0, -1).join('/') === want.slice(0, -1).join('/')
      && segs(r.route).filter((s) => s.startsWith(':')).length === want.filter((s) => s.startsWith(':')).length);
    if (orphans.length !== 1) continue;
    const o = orphans[0];
    // Los parámetros conservan el nombre que ya tenía la ruta de la tabla.
    const newRoute = '/' + want.map((s, i) => (s.startsWith(':') ? segs(o.route)[i] : s)).join('/');
    tableFixes.push({ file: o.file, from: o.route, to: newRoute });
    tableTaken.add(o.file);
    for (const p of list) handled.add(p);
  }

  // 2) Enlace por enlace: sólo lo inequívoco; lo demás, a la IA.
  for (const p of problems) {
    if (handled.has(p)) continue;
    const key = shapeKey(p.path);
    const spelling = routes.filter((r) => shapeKey(r.route) === key);
    let to = null;
    let why = '';
    if (spelling.length === 1) { to = spelling[0].route; why = 'misma ruta con otra grafía'; }
    else if (spelling.length === 0 && segs(p.path).length >= 2) {
      const prefix = segs(p.path).slice(0, -1).join('/');
      const siblings = routes.filter((r) => segs(r.route).length === segs(p.path).length && segs(r.route).slice(0, -1).join('/') === prefix);
      if (siblings.length === 1) { to = siblings[0].route; why = 'la única ruta bajo el mismo prefijo'; }
    }
    // Un enlace con ${…} lleva una expresión que una ruta con :param no sabría reponer: a la IA.
    if (to && !p.dynamic && !to.includes(':')) linkFixes.push({ file: p.file, start: p.start, body: p.body, to, why });
    else needsAi.push({ file: p.file, line: p.line, target: p.target, path: p.path });
  }
  return { problems, linkFixes, tableFixes, needsAi };
}

/**
 * Aplica las correcciones de enlace. Conserva lo que sigue a la ruta (?query, #ancla).
 * @returns {Map<string,string>} sólo los archivos que cambian
 */
export function applyLinkFixes(files, linkFixes) {
  const out = new Map();
  const byFile = new Map();
  for (const f of linkFixes) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
  for (const [file, list] of byFile) {
    let src = files.get(file);
    for (const f of [...list].sort((a, b) => b.start - a.start)) {
      const suffix = /[?#].*$/.exec(f.body)?.[0] ?? '';
      src = src.slice(0, f.start) + f.to + suffix + src.slice(f.start + f.body.length);
    }
    out.set(file, src);
  }
  return out;
}

/** El mensaje para que la IA repare un enlace (entra al ciclo de reparación del Verifier). */
export function linkRepairMessage(problem, routes) {
  const table = routes.map((r) => r.route).join('  ');
  return `Internal link "${problem.target.replace(/:x/g, '${…}')}" goes to a route this site does not have. ` +
    `The routes of this site are: ${table}. Change the link to the right route from that list ` +
    '(keep any template expression such as ${id} in the matching position); if none of them fits, remove the link. ' +
    'Do NOT invent routes and do not change anything else in the file.';
}
