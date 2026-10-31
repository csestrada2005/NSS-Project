/**
 * materialFiles — qué archivos puede traer el cliente al crear un proyecto (6D-1, 2026-10-27).
 *
 * PDF e imágenes (PNG, JPG, WebP, SVG): los que el lector de adjuntos ya sabe leer y el almacén ya acepta (mismos topes que
 * server/assets.js). Los archivos de diseño (.ai, .psd, .fig…) NO se leen: se rechazan con el motivo claro y se pide exportarlos
 * a PNG o SVG, en vez de ignorarlos en silencio. Excel, Word y CSV quedan para después.
 */
export const MATERIAL_ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp,image/svg+xml';
export const MAX_MATERIAL_FILES = 12; // Z2: 4 PDFs + 6 ilustraciones + 1 logo, y uno de margen
export const MAX_MATERIAL_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_MATERIAL_PDF_BYTES = 20 * 1024 * 1024;

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const DESIGN_FILE = /\.(ai|psd|psb|eps|indd|idml|sketch|fig|xd|afdesign|cdr)$/i;

/**
 * @param {{ name: string, type: string, size: number }} file
 * @returns {{ ok: true, kind: 'document' | 'image' } | { ok: false, reason: 'design' | 'unsupported' | 'too_large' | 'empty' }}
 */
export function classifyMaterial(file) {
  if (DESIGN_FILE.test(String(file?.name ?? ''))) return { ok: false, reason: 'design' };
  if (!file || !(file.size > 0)) return { ok: false, reason: 'empty' };
  if (file.type === 'application/pdf') {
    return file.size > MAX_MATERIAL_PDF_BYTES ? { ok: false, reason: 'too_large' } : { ok: true, kind: 'document' };
  }
  if (IMAGE_TYPES.has(file.type)) {
    return file.size > MAX_MATERIAL_IMAGE_BYTES ? { ok: false, reason: 'too_large' } : { ok: true, kind: 'image' };
  }
  return { ok: false, reason: 'unsupported' };
}

/**
 * Lo que se suma a la lista: los que valen (sin repetir y hasta el tope) y los rechazados con su motivo.
 * @template {{ name: string, type: string, size: number }} F
 * @param {F[]} current
 * @param {F[]} incoming
 * @returns {{ accepted: F[], rejected: { name: string, reason: 'design' | 'unsupported' | 'too_large' | 'empty' | 'too_many' | 'duplicate' }[] }}
 */
export function addMaterial(current, incoming) {
  const accepted = [...current];
  const rejected = [];
  for (const file of incoming) {
    const verdict = classifyMaterial(file);
    if (!verdict.ok) { rejected.push({ name: file.name, reason: verdict.reason }); continue; }
    if (accepted.some((f) => f.name === file.name && f.size === file.size)) { rejected.push({ name: file.name, reason: 'duplicate' }); continue; }
    if (accepted.length >= MAX_MATERIAL_FILES) { rejected.push({ name: file.name, reason: 'too_many' }); continue; }
    accepted.push(file);
  }
  return { accepted, rejected };
}
