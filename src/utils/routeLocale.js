/**
 * routeLocale — el idioma del sitio (site.json) y las rutas en ese idioma (2026-10-21, parte B de la entrega 4).
 *
 * Un sitio en español no debe tener `/about` ni `/services`: la ruta se lee en la barra de direcciones. Una tabla corta de
 * equivalencias es↔en (sin IA, sin adivinar traducciones): lo que no está en la tabla se DEJA y se registra.
 * Sólo en la primera construcción: nunca se reescriben rutas de un sitio que ya se pudo publicar.
 *
 * shortcut: "antes de la primera publicación" se aproxima con "primera construcción"; subir a "sin despliegue
 * registrado" cuando el orquestador sepa si el proyecto ya se publicó.
 */

import { collectLinks } from './linkAudit.js';

/** [español, inglés] — un segmento de ruta pública, ya en minúsculas y con guiones. */
const PAIRS = [
  ['nosotros', 'about'], ['sobre-nosotros', 'about-us'], ['contacto', 'contact'], ['contactanos', 'contact-us'],
  ['servicios', 'services'], ['clases', 'classes'], ['productos', 'products'], ['galeria', 'gallery'],
  ['equipo', 'team'], ['precios', 'pricing'], ['tarifas', 'rates'], ['preguntas-frecuentes', 'faq'],
  ['horarios', 'schedule'], ['ubicacion', 'location'], ['resenas', 'reviews'], ['testimonios', 'testimonials'],
  ['reservas', 'booking'], ['reservar', 'book'], ['citas', 'appointments'], ['cursos', 'courses'], ['habitaciones', 'rooms'],
  ['tienda', 'shop'], ['carrito', 'cart'], ['noticias', 'news'], ['eventos', 'events'], ['menu', 'menu'],
  ['terminos', 'terms'], ['privacidad', 'privacy'], ['historia', 'story'], ['proyectos', 'projects'],
  ['portafolio', 'portfolio'], ['especialidades', 'specialties'], ['planes', 'plans'], ['membresias', 'memberships'],
];
const ES_TO_EN = new Map(PAIRS);
const EN_TO_ES = new Map(PAIRS.map(([es, en]) => [en, es]));

/** Idioma del sitio según src/data/site.json. 'es' si no hay (proyecto viejo); otro idioma → 'en' y `fallback: true`. */
export function siteLangOf(files) {
  const raw = typeof files?.get === 'function' ? files.get('src/data/site.json') : null;
  if (typeof raw !== 'string') return { lang: 'es', fallback: false };
  try {
    const lang = JSON.parse(raw)?.lang;
    if (lang === 'es' || lang === 'en') return { lang, fallback: false };
    return { lang: 'en', fallback: true };
  } catch {
    return { lang: 'es', fallback: false };
  }
}

/**
 * La ruta pública en el idioma del sitio. `known`: el segmento está en la tabla (de cualquier lado).
 * @param {string} route  "/about"
 * @param {'es'|'en'} lang
 * @returns {{ route: string, changed: boolean, known: boolean }}
 */
export function localizeRoute(route, lang) {
  const seg = String(route).replace(/^\//, '');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(seg)) return { route, changed: false, known: false };
  const target = lang === 'en' ? ES_TO_EN : EN_TO_ES;
  const other = lang === 'en' ? EN_TO_ES : ES_TO_EN;
  if (target.has(seg) && target.get(seg) !== seg) return { route: `/${target.get(seg)}`, changed: true, known: true };
  return { route, changed: false, known: target.has(seg) || other.has(seg) };
}

/**
 * Qué rutas públicas cambian de idioma. Nunca pisa una ruta que ya existe.
 * @param {{ route: string, access?: string, redirect?: unknown }[]} routes la tabla (assembleApp)
 * @returns {{ renames: { from: string, to: string }[], unknown: string[] }}
 */
export function planRouteRenames(routes, lang) {
  const taken = new Set(routes.map((r) => r.route));
  const renames = [];
  const unknown = [];
  for (const r of routes) {
    if (r.route === '/' || r.redirect || (r.access && r.access !== 'public')) continue;
    if (/^\/(login|reset-password|admin|cliente)(\/|$)/.test(r.route)) continue;
    const l = localizeRoute(r.route, lang);
    if (!l.known) { unknown.push(r.route); continue; }
    if (!l.changed || taken.has(l.route) || renames.some((x) => x.to === l.route)) continue;
    renames.push({ from: r.route, to: l.route });
  }
  return { renames, unknown };
}

/**
 * Los enlaces de todos los archivos que apuntan a una ruta renombrada (conserva ?query y #ancla). Sólo
 * lo inequívoco: la ruta es exactamente la que cambió; nunca un enlace con ${…}.
 * @returns {{ file: string, start: number, body: string, to: string, why: string }[]}
 */
export function linkFixesForRenames(files, renames) {
  const map = new Map(renames.map((r) => [r.from, r.to]));
  const out = [];
  for (const [file, src] of files) {
    if (!/^src\/.*\.tsx$/.test(file) || /^src\/(modules|kits)\//.test(file) || typeof src !== 'string') continue;
    for (const link of collectLinks(file, src)) {
      if (link.dynamic || !map.has(link.path)) continue;
      out.push({ file, start: link.start, body: link.body, to: map.get(link.path), why: 'ruta en el idioma del sitio' });
    }
  }
  return out;
}
