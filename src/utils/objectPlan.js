/**
 * Plan de objetos (bloque de objetos visuales, 2026-10-15).
 *
 * El planificador, en la MISMA llamada del plan, lista los objetos que va a
 * mostrar y elige un medio para cada uno. Aquí, sin IA:
 *  - se valida cada elección contra la lista de medios (src/services/design/media.js);
 *    si la condición no se cumple, baja al siguiente medio disponible;
 *  - las fotos de objeto se buscan con tope (MAX_OBJECT_SEARCHES) y sólo se
 *    aceptan las que su descripción confirma (palabras que da el planificador);
 *    si ninguna sirve, el objeto baja de medio con su línea en consola;
 *  - en orgánica se descartan fotos DE BANCO con personas (las del cliente no).
 */
import { MEDIA, mediaFor, MAX_OBJECT_SEARCHES, PHOTOS_PER_OBJECT, NEVER_MEDIUM } from '../services/design/media.js';
import { DIRECTIONS, CURRENT_VERSION } from '../services/design/directions.js';
import { ILLUSTRATION_FEATURE } from './productFacts.js';

const MAX_OBJECTS = 12;
export const PEOPLE_RE = /\b(person|people|man|men|woman|women|girl|boy|child|kid|smil\w*|portrait|face|crowd|couple)\b/i;

/** Direcciones que prohíben gente de banco (sus reglas dicen «no stock people» / sin stock). */
export const NO_STOCK_PEOPLE_DIRECTIONS = new Set(['soft-organic', 'warm-institutional', 'street-maximalist']);
/** El pedido, el material o las respuestas piden «sin gente». */
export const NO_PEOPLE_TEXT = /\b(sin\s+(gente|personas)|no\s+(stock\s+)?(people|persons)|without\s+(stock\s+)?people)\b/i;

/**
 * 6D-L/3: el banco de fotos del brief sin las que muestran gente. Si quedarían menos de `min`, se deja como estaba
 * (un sitio con alguna foto de gente es mejor que uno sin fotos).
 */
export function withoutPeople(images, min = 3) {
  const kept = (images ?? []).filter((i) => !PEOPLE_RE.test(String(i?.description ?? '')));
  return kept.length >= min ? kept : (images ?? []);
}
const str = (v, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Objetos del JSON del planificador, limpios. */
export function parseObjects(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_OBJECTS).map((o) => ({
    name: str(o?.name),
    scene: str(o?.scene),
    medium: str(o?.medium, 30),
    photoQuery: str(o?.photo_query, 60),
    matchWords: Array.isArray(o?.photo_match) ? o.photo_match.map((w) => str(w, 30).toLowerCase()).filter(Boolean).slice(0, 5) : [],
    persist: o?.persist === true,
    // 2026-10-15: dentro de una película de escenas o en una sección normal.
    context: o?.context === 'scene' ? 'scene' : 'section',
    // Para ilustración de producto: qué pieza (notification | scan | payment).
    piece: ['notification', 'scan', 'payment'].includes(o?.piece) ? o.piece : '',
  })).filter((o) => o.name);
}

/** ¿Se puede usar este medio para este objeto? */
function allowed(mediumId, ctx, obj = {}) {
  const m = mediaFor(ctx.direction, obj.context).find((x) => x.id === mediumId);
  if (!m) return false;
  if (m.needs === 'screenshots' && !(ctx.screenshots > 0)) return false;
  if (m.needs === 'digital-product') {
    // Sólo producto digital según el brief y sólo funciones que el cliente nombró.
    if (!ctx.digital) return false;
    const need = ILLUSTRATION_FEATURE[obj.piece];
    if (!need || !(ctx.features ?? []).includes(need)) return false;
  }
  return true;
}

/** Siguiente medio permitido después de `fromId`, en el orden de la dirección para ese contexto. */
export function nextMedium(fromId, ctx, obj = {}) {
  const list = mediaFor(ctx.direction, obj.context);
  const from = list.findIndex((m) => m.id === fromId);
  return list.slice(from + 1).find((m) => m.id !== 'photo' && allowed(m.id, ctx, obj))?.id ?? 'tell';
}

const REASONS = {
  'device-frame': 'sin capturas del cliente',
  'product-illustration': 'no es producto digital o el cliente no nombró esa función',
  photo: 'sin búsqueda de foto',
  other: 'no aplica en esta dirección',
};

/**
 * Valida el medio de cada objeto. Las fotos piden búsqueda (hasta el tope);
 * las que pasan del tope bajan de medio.
 * @returns {{ resolved: object[], searches: object[] }}
 */
export function resolveObjects(objects, ctx) {
  let searches = 0;
  const resolved = [];
  for (const o of objects) {
    let medium = MEDIA.some((m) => m.id === o.medium) ? o.medium : 'tell';
    let reason = null;
    if (medium === 'photo' && (!o.photoQuery || o.matchWords.length === 0)) reason = REASONS.photo;
    else if (medium === 'photo' && searches >= MAX_OBJECT_SEARCHES) reason = `tope de ${MAX_OBJECT_SEARCHES} búsquedas`;
    else if (!allowed(medium, ctx, o)) reason = REASONS[medium] ?? REASONS.other;
    if (reason) {
      const to = nextMedium(medium, ctx, o);
      resolved.push({ ...o, medium: to, downgradedFrom: medium, reason });
      continue;
    }
    if (medium === 'photo') searches++;
    resolved.push({ ...o, medium });
  }
  // Un solo lenguaje visual por película: si una escena usa ilustración de
  // producto, las fotos de banco de las escenas bajan de medio.
  if (resolved.some((o) => o.context === 'scene' && o.medium === 'product-illustration')) {
    for (const o of resolved) {
      if (o.context === 'scene' && o.medium === 'photo') {
        Object.assign(o, { medium: nextMedium('photo', ctx, o), downgradedFrom: 'photo', reason: 'un solo lenguaje visual en la película' });
      }
    }
  }
  return { resolved, searches: resolved.filter((o) => o.medium === 'photo') };
}

const luminanceOfHex = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};

/** Tope de luminancia del color dominante para "foto oscura" (R-A: oscura, no negra). */
export const DARK_PHOTO_MAX_LUMINANCE = 0.22;

/**
 * ¿La foto encaja con el ánimo de la dirección? Cinematográfica: color
 * dominante oscuro. Sin color conocido, se acepta. Vale para las fotos de
 * objeto y para las fotos generales del sitio.
 */
export function fitsPhotoMood(img, direction) {
  const mood = DIRECTIONS[direction]?.versions[CURRENT_VERSION]?.theme.photo?.mood ?? 'any';
  if (mood !== 'dark' || !img?.color) return true;
  return luminanceOfHex(img.color) <= DARK_PHOTO_MAX_LUMINANCE;
}

/**
 * Fotos de banco que su descripción confirma como el objeto y que encajan con
 * el ánimo de la dirección. Una descripción que sólo repite la palabra
 * buscada no confirma nada.
 */
export function matchPhotos(images, words, direction) {
  const ws = words.map((w) => w.toLowerCase());
  return (images ?? []).filter((img) => {
    const d = String(img?.description ?? '').toLowerCase();
    if (!d || img?.description_fallback) return false;
    if (!fitsPhotoMood(img, direction)) return false;
    if (direction === 'soft-organic' && PEOPLE_RE.test(d)) return false;
    return ws.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(d));
  }).slice(0, PHOTOS_PER_OBJECT);
}

/** Bloque de DESIGN.md con las fotos de objetos ('' si no hay). */
export function objectPhotosBlock(entries) {
  const rows = entries.flatMap((e) => e.photos.map((p) =>
    `| ${p.url} | ${String(p.description ?? '').replace(/\|/g, '/')} | ${p.author_name ?? ''} | OBJETO: ${e.name} |`));
  if (rows.length === 0) return '';
  return ['## Object photos', '', 'Stock photos found for the objects of the plan (use each one only for its object, with BrandPhoto).', '',
    '| URL | Description | Credit | Role |', '| --- | --- | --- | --- |', ...rows, ''].join('\n');
}

/** El plan decidido, para el constructor. */
export function objectsNote(resolved, photosByName) {
  if (resolved.length === 0) return '';
  const rule = (id) => MEDIA.find((m) => m.id === id)?.rule ?? '';
  return [
    'OBJECT PLAN — decided and checked by Wyrd, follow it exactly:',
    ...resolved.map((o) => {
      const photos = photosByName.get(o.name) ?? [];
      return `- ${o.name}${o.scene ? ` (${o.scene})` : ''}: ${o.medium.toUpperCase()} — ${rule(o.medium)}` +
        (photos.length ? ` Photos: ${photos.map((p) => p.url).join(' , ')}` : '') +
        (o.persist ? ' It CONTINUES across scenes: render it once and change only its content.' : '');
    }),
    NEVER_MEDIUM,
  ].join('\n');
}

/** Instrucción para el planificador (va en las reglas de la dirección). */
export function objectPlanInstruction(direction, screenshots, facts = { digital: false, features: [] }) {
  const pieces = Object.entries(ILLUSTRATION_FEATURE).filter(([, f]) => (facts.features ?? []).includes(f)).map(([piece]) => piece);
  const availability = (m) => {
    if (m.needs === 'screenshots' && !screenshots) return ' (NOT available: the client uploaded no screenshots)';
    if (m.needs === 'digital-product') {
      if (!facts.digital) return ' (NOT available: the product is not digital)';
      return pieces.length ? ` (allowed pieces: ${pieces.join(', ')} — only these, the client stated them)` : ' (NOT available: the client stated no product features)';
    }
    return '';
  };
  const list = mediaFor(direction).map((m) => `${m.priority}. ${m.id}${availability(m)}: ${m.rule}`);
  const sceneOrder = DIRECTIONS[direction]?.versions[CURRENT_VERSION]?.mediaOrder?.scene;
  if (sceneOrder) list.push(`Inside SCENES this direction prefers: ${sceneOrder.join(' > ')}. One visual language per film: never mix stock photos with product illustrations in the same film.`);
  return [
    'OBJECT PLAN (planner): before writing scenes, decide HOW each concrete object you will show is shown. Add to your JSON',
    '"objects": [{ "name": "parking barrier", "scene": "hero scene 4", "context": "scene" | "section", "medium": "<id>", "piece": "notification" | "scan" | "payment", "photo_query": "parking gate barrier", "photo_match": ["barrier", "gate"], "persist": false }]',
    '(context "scene" = inside a scroll film of scenes; piece only for product-illustration; photo_query and photo_match only for "photo": English search terms and 2-3 words that MUST appear in a matching photo description; persist = the same object continues across scenes). Media, in order of preference (inside scenes this direction may prefer another order, below):',
    ...list,
    NEVER_MEDIUM,
  ].join('\n');
}
