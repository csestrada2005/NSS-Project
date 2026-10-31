// 6D-Z/Z2 (2026-10-31): el papel de cada archivo del paso 2. El dueño elige (Logo, Solo de inspiración, Otro) o deja «Que Wyrd decida»:
// entonces el lector de visión que ya mira las imágenes añade una línea «KIND:» y de ahí sale el papel. Sin IA aquí.
// Regla de seguridad: en duda, ilustración (se muestra entera, sin recortar ni recolorear).

import { pointsFromReading } from './signatureMotion.js';

// N5: el desplegable ofrece solo estas dos; "inspiration" y "other" siguen entendidos por el resto del flujo pero ya no se ofrecen.
export const MATERIAL_ROLE_CHOICES = ['auto', 'logo'];

/** E-B: nota automática de un logo claro (FOR: dark): solo se lee sobre fondo oscuro, así que el header va oscuro. */
export const DARK_LOGO_NOTE = 'Logo claro, hecho para fondo oscuro: úsalo solo sobre fondo oscuro (el header va oscuro).';

/** ¿El PNG trae canal de transparencia? Solo mira la cabecera (color tipo 4 o 6, o un chunk tRNS). */
export function pngHasAlpha(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 26 || sig.some((v, i) => b[i] !== v)) return false;
  if (b[25] === 4 || b[25] === 6) return true;
  const head = String.fromCharCode(...b.slice(0, Math.min(b.length, 1024)));
  return head.includes('tRNS');
}

/** Pista para el lector: nombre, tipo y transparencia del archivo. */
export function readerFileHint({ name, mime, alpha }) {
  return `File: "${name}" (${mime || 'image'}${alpha ? ', PNG with a transparency channel' : ''}). A vector (SVG) or a transparent PNG is usually an illustration or a logo.`;
}

const KINDS = ['photo', 'illustration', 'logo', 'screenshot'];

/**
 * Qué es la imagen, según la lectura guardada. null = no hay lectura (el papel queda como hoy).
 * Primero la línea «KIND:»; si falta, palabras de la descripción; lo ambiguo es ilustración.
 */
export function kindFromReading(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const m = /^KIND:\s*([A-Za-z]+)/im.exec(s);
  if (m) {
    const k = m[1].toLowerCase();
    return KINDS.includes(k) ? k : 'illustration';
  }
  const low = s.toLowerCase();
  const art = /\b(dibujo|ilustraci[oó]n|illustration|line ?art|vector|trazo|drawing|pattern|patr[oó]n)\b/.test(low);
  const photo = /\b(fotograf[ií]a|photograph|photo)\b/.test(low);
  if (photo && !art) return 'photo';
  return 'illustration';
}

/** Para un SVG (el lector no acepta vectores): por el nombre. */
export const kindFromName = (name) => (/logo/i.test(String(name ?? '')) ? 'logo' : 'illustration');

/** Roles de la foto del cliente a partir de la clase detectada. «photo» queda sin papel (general). */
export const rolesFromKind = (kind) => (kind === 'illustration' ? ['illustration'] : kind === 'logo' ? ['logo'] : kind === 'screenshot' ? ['screenshot'] : []);

/**
 * Z8: las fotos del cliente que salen de las imágenes del paso 2 (las que aún no están en `existing`). La clase sale de la lectura; un SVG,
 * o una imagen que NO se pudo leer (`unreadableIds`), se decide por el archivo: «logo» en el nombre da logo y el resto ilustración
 * (se muestra entera). Lo que el dueño eligió (Logo) manda siempre. «Solo de inspiración» no se publica.
 * @param {{ id: string, kind: string, mime_type?: string, original_name: string, public_url: string, width?: number|null, height?: number|null }[]} material
 * @param {Record<string, { role?: string, note?: string }> | undefined} choices
 * @param {Map<string, string>} readings
 * @param {Set<string> | string[]} unreadableIds
 * @param {{ assetId: string }[]} existing
 */
export function seedMaterialUploads(material, choices, readings, unreadableIds = [], existing = []) {
  const unreadable = new Set(unreadableIds);
  const out = [...existing];
  for (const a of material ?? []) {
    if (a.kind !== 'image' || out.some((u) => u.assetId === a.id)) continue;
    const byFile = a.mime_type === 'image/svg+xml' || unreadable.has(a.id);
    const kind = byFile ? kindFromName(a.original_name) : kindFromReading(readings?.get(a.id));
    const up = uploadForMaterial({ assetId: a.id, url: a.public_url, name: a.original_name, width: a.width ?? null, height: a.height ?? null }, choices?.[a.id], kind);
    if (!up) continue;
    const isLogo = up.roles.includes('logo');
    // E-B: un logo claro no lleva fondo propio; una imagen con fondo claro y opaco queda marcada para fundirla con la página.
    if (isLogo && !up.note && /^FOR:\s*dark\b/im.test(String(readings?.get(a.id) ?? ''))) up.note = DARK_LOGO_NOTE;
    if (!isLogo && choices?.[a.id]?.lightBg) up.lightBg = true;
    if (!isLogo && choices?.[a.id]?.svg) up.svg = choices[a.id].svg;
    // E-D: las posiciones que el lector dio de los íconos de una imagen ancha (la firma con puntos tocables solo las usa si existen).
    const pts = pointsFromReading(readings?.get(a.id));
    if (!isLogo && pts.length > 0) up.points = pts;
    out.push(up);
  }
  return out;
}

/**
 * La foto del cliente para un archivo del paso 2, o null si no se publica («Solo de inspiración»).
 * @param {{ assetId: string, url: string, name: string, width?: number|null, height?: number|null }} base
 * @param {{ role?: string, note?: string } | undefined} choice
 * @param {string | null} kind clase detectada (solo cuenta con «Que Wyrd decida»)
 */
export function uploadForMaterial(base, choice, kind) {
  const role = choice?.role ?? 'auto';
  if (role === 'inspiration') return null;
  if (role === 'logo') return { ...base, roles: ['logo'], note: '' };
  if (role === 'other') return { ...base, roles: [], note: String(choice?.note ?? '').trim().slice(0, 200) };
  return { ...base, roles: rolesFromKind(kind), note: '' };
}
