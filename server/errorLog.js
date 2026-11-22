import crypto from 'node:crypto';

// B4: registro de errores. Un solo helper: reportError(area, err, ctx). Sigue escribiendo en consola (como antes) y, si hay base, lo apunta
// en app_error_log vía report_app_error (agrupa por huella = ruta + mensaje + hora). NUNCA lanza ni rompe la petición: si la tabla no existe
// todavía (migración sin aplicar) o la base falla, sólo queda la consola.

const MAX_MESSAGE = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Quita lo que parezca llave, token o correo, y recorta. Es lo que se guarda: nada de esto sale sin pasar por aquí. */
export function scrub(input, max = MAX_MESSAGE) {
  let s = String(input ?? '');
  s = s
    .replace(/eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, '[token]')                                  // JWT
    .replace(/\bBearer\s+\S+/gi, 'Bearer [token]')
    .replace(/\b(sk|pk|rk|sb|whsec|re|ghp|gho|xox[a-z])[-_][\w-]{6,}/gi, '[llave]')          // prefijos comunes de llaves
    .replace(/([?&;,\s"']?)(api[_-]?key|token|secret|password|passwd|authorization|apikey|key)(["']?\s*[:=]\s*)(["']?)[^\s"'&,;]+/gi, '$1$2$3$4[oculto]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[correo]')                                       // correos
    .replace(/[A-Za-z0-9_-]{24,}/g, (m) => (UUID.test(m) || !/\d/.test(m) || !/[A-Za-z]/.test(m) ? m : '[secreto]')); // cadenas largas con letras y números
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Quita query/hash y vuelve los ids genéricos para que la misma ruta agrupe. */
export function normalizeRoute(route) {
  return String(route ?? '').split(/[?#]/)[0].replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').slice(0, 200);
}

export function fingerprint(route, message, now = new Date()) {
  const hour = now.toISOString().slice(0, 13);
  return crypto.createHash('sha1').update(`${route}|${message}|${hour}`).digest('hex');
}

const AREAS = new Set(['wyrd', 'crm', 'sitio', 'navegador']);
let getDb = () => null;
/** server.js lo llama una vez, con el cliente de servicio de la base principal. */
export function setErrorDb(fn) { getDb = fn; }

/**
 * @param {'wyrd'|'crm'|'sitio'|'navegador'} area
 * @param {unknown} err  Error o texto
 * @param {{ route?: string, status?: number, userId?: string, projectId?: string, label?: string }} [ctx]
 * @returns {Promise<void>} nunca rechaza
 */
export async function reportError(area, err, ctx = {}) {
  if (ctx.label) console.error(ctx.label, err); else console.error(err);
  return recordError(area, err, ctx);
}

/** Sólo apunta (sin consola): para quien ya escribió en consola. */
export async function recordError(area, err, ctx = {}) {
  try {
    const db = getDb();
    if (!db || !AREAS.has(area)) return;
    const message = scrub(err instanceof Error ? err.message : err);
    const route = normalizeRoute(ctx.route ?? ctx.label ?? '');
    const uuid = (v) => (typeof v === 'string' && UUID.test(v) ? v : null);
    const { error } = await db.rpc('report_app_error', {
      p_area: area, p_route: route, p_status: Number.isInteger(ctx.status) ? ctx.status : null, p_message: message,
      p_fingerprint: fingerprint(route, message), p_user: uuid(ctx.userId), p_project: uuid(ctx.projectId),
    });
    if (error) console.error('[errorLog] no se pudo registrar:', error.message);
  } catch (e) {
    console.error('[errorLog] fallo al registrar:', e?.message ?? e);
  }
}

/** De la ruta (path) al área: dónde le pasó al usuario. */
export function areaForPath(path = '') {
  if (/^\/api\/(crm|admin|deals|clients)\b/.test(path)) return 'crm';
  if (/\/static-|^\/api\/public\//.test(path)) return 'sitio';
  return 'wyrd';
}

/**
 * Reemplazo directo de console.error(...) dentro de un módulo: mismos argumentos, misma salida en consola, y además lo apunta.
 * Ruta = la etiqueta ('[staticEdit] failed:'); mensaje = el resto de los argumentos.
 */
export function loggerFor(area) {
  return (...args) => {
    console.error(...args);
    const [label, ...rest] = args;
    const text = (rest.length ? rest : [label]).map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : (a?.message ?? JSON.stringify(a)))).join(' ');
    void recordError(area, text, { label: typeof label === 'string' ? label : '' });
  };
}
