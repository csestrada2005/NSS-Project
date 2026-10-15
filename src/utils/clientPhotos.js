/**
 * Fotos del cliente (objetos visuales, 2026-10-15, diseño de Samuel).
 *
 * Por foto: chips de papel (selección múltiple) + nota libre opcional. Los
 * papeles son DETERMINISTAS (reglas que dependen de ellos): el marco de
 * dispositivo sólo acepta "screenshot"; la portada se revisa por tamaño y
 * orientación al subir; la galería pide ≥5 fotos; el logo es el de la marca.
 * Sin chip ni nota → "general" (la IA la ubica con lo que ve en la foto).
 *
 * Lo que el cliente indica cuenta como PEDIDO EXPLÍCITO (precedencia sobre las
 * fotos de banco y sobre la elección de la IA). Mientras se elige el estilo
 * viven en pending_generation; después, en DESIGN.md ("## Client photos").
 */

export const PHOTO_ROLES = ['hero', 'gallery', 'team', 'product', 'place', 'screenshot', 'logo'];
export const HERO_MIN_WIDTH = 1600;
/** Tope de fotos sin etiqueta que se leen con IA (una sola llamada). */
export const MAX_UNTAGGED_READS = 12;
export const GALLERY_MIN = 5;

/**
 * Aviso inmediato para una foto marcada Portada: pequeña para pantalla
 * completa, o vertical (en una portada a lo ancho se recorta mal).
 * @returns {null | 'small' | 'portrait'}
 */
export function heroWarning({ width, height }) {
  if (!width || !height) return null;
  if (height > width) return 'portrait';
  if (width < HERO_MIN_WIDTH) return 'small';
  return null;
}

const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

/** Rol efectivo: los chips; sin chips ni nota, "general". */
export const rolesOf = (u) => (u.roles?.length ? u.roles : ['general']);

/** Bloque de DESIGN.md con las fotos del cliente ('' si no hay). */
export function clientPhotosBlock(uploads) {
  const list = (uploads ?? []).filter((u) => u && u.url);
  if (list.length === 0) return '';
  const gallery = list.filter((u) => u.roles?.includes('gallery')).length;
  return [
    '## Client photos',
    '',
    'Photos the CLIENT uploaded. Their role and note are an EXPLICIT REQUEST: use each one where it says, before any stock photo and over your own preference. Show them with BrandPhoto (logos keep their real colors).',
    '- role "hero": it IS the hero image (replaces the stock HERO).',
    '- role "screenshot": the only images allowed inside DeviceFrame.',
    '- role "logo": the brand logo in the header and the footer.',
    gallery > 0 && gallery < GALLERY_MIN
      ? `- Only ${gallery} gallery photo(s): fewer than ${GALLERY_MIN}, so NO gallery section; use them in other sections.`
      : '',
    '',
    '| URL | Role | Note | Origin |',
    '| --- | --- | --- | --- |',
    ...list.map((u) => `| ${u.url} | ${rolesOf(u).join(', ')} | ${cell(u.note || u.reading || '')} | CLIENTE |`),
    '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}

/** Fotos del cliente leídas de DESIGN.md. */
export function parseClientPhotos(designMd) {
  const section = /## Client photos\s*\n([\s\S]*?)(\n## |\s*$)/.exec(String(designMd ?? ''))?.[1] ?? '';
  const out = [];
  for (const m of section.matchAll(/^\|\s*(https?:\/\/[^\s|]+)\s*\|\s*([^|]*)\|\s*([^|]*)\|\s*CLIENTE\s*\|/gm)) {
    out.push({ url: m[1], roles: m[2].split(',').map((r) => r.trim()).filter(Boolean), note: m[3].trim() });
  }
  return out;
}

export const clientPhotosWithRole = (designMd, role) => parseClientPhotos(designMd).filter((p) => p.roles.includes(role));
