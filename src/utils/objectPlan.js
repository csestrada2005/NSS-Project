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

const MAX_OBJECTS = 12;
const PEOPLE_RE = /\b(person|people|man|men|woman|women|girl|boy|child|kid|smil\w*|portrait|face|crowd|couple)\b/i;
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
  })).filter((o) => o.name);
}

/** ¿Se puede usar este medio aquí? */
function allowed(mediumId, ctx) {
  const m = mediaFor(ctx.direction).find((x) => x.id === mediumId);
  if (!m) return false;
  if (m.needs === 'screenshots' && !(ctx.screenshots > 0)) return false;
  return true;
}

/** Siguiente medio permitido después de `fromId` (por prioridad). */
export function nextMedium(fromId, ctx) {
  const from = MEDIA.find((m) => m.id === fromId)?.priority ?? 0;
  return mediaFor(ctx.direction).find((m) => m.priority > from && allowed(m.id, ctx) && m.id !== 'photo')?.id ?? 'tell';
}

const REASONS = { 'device-frame': 'sin capturas del cliente', photo: 'sin búsqueda de foto', other: 'no aplica en esta dirección' };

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
    else if (!allowed(medium, ctx)) reason = REASONS[medium] ?? REASONS.other;
    if (reason) {
      const to = nextMedium(medium, ctx);
      resolved.push({ ...o, medium: to, downgradedFrom: medium, reason });
      continue;
    }
    if (medium === 'photo') searches++;
    resolved.push({ ...o, medium });
  }
  return { resolved, searches: resolved.filter((o) => o.medium === 'photo') };
}

/** Fotos de banco que su descripción confirma como el objeto. */
export function matchPhotos(images, words, direction) {
  const ws = words.map((w) => w.toLowerCase());
  return (images ?? []).filter((img) => {
    const d = String(img?.description ?? '').toLowerCase();
    if (!d) return false;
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
export function objectPlanInstruction(direction, screenshots) {
  const list = mediaFor(direction)
    .map((m) => `${m.priority}. ${m.id}${m.needs === 'screenshots' && !screenshots ? ' (NOT available: the client uploaded no screenshots)' : ''}: ${m.rule}`);
  return [
    'OBJECT PLAN (planner): before writing scenes, decide HOW each concrete object you will show is shown. Add to your JSON',
    '"objects": [{ "name": "parking barrier", "scene": "hero scene 4", "medium": "<id>", "photo_query": "parking gate barrier", "photo_match": ["barrier", "gate"], "persist": false }]',
    '(photo_query and photo_match only for "photo": English search terms and 2-3 words that MUST appear in a matching photo description; persist = the same object continues across scenes). Media, in order of preference:',
    ...list,
    NEVER_MEDIUM,
  ].join('\n');
}
