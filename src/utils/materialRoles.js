// 6D-Z/Z2 (2026-10-31): el papel de cada archivo del paso 2. El dueño elige (Logo, Solo de inspiración, Otro) o deja «Que Wyrd decida»:
// entonces el lector de visión que ya mira las imágenes añade una línea «KIND:» y de ahí sale el papel. Sin IA aquí.
// Regla de seguridad: en duda, ilustración (se muestra entera, sin recortar ni recolorear).

// N5: el desplegable ofrece solo estas dos; "inspiration" y "other" siguen entendidos por el resto del flujo pero ya no se ofrecen.
export const MATERIAL_ROLE_CHOICES = ['auto', 'logo'];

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
