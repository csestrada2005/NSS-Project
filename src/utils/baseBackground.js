/**
 * baseBackground — quién decide si el sitio es claro u oscuro (6E · E-B, 2026-10-31). Sin IA.
 *
 * Priority: el brief decía «estética limpia, con mucho espacio en blanco» y el folleto era blanco, pero el azul marino traía la etiqueta
 * «Uso: fondos» y esa etiqueta ganó: todo el sitio salió navy. Orden de decisión (gana el primero que dice algo):
 *   1. lo que el cliente pide en su texto («fondo blanco», «estilo oscuro»);
 *   2. las palabras de estética del material («limpia», «espacio en blanco», «luminoso»… o sus opuestos);
 *   3. cómo se ven las piezas que el cliente ya diseñó (el lector de PDFs anota TONE: light|dark por documento; manda la mayoría);
 *   4. el color de marca con papel de «fondo». Si 2 o 3 dijeron «claro», ese color ya no pinta todo el sitio: pinta los bloques con peso;
 *   5. la dirección de arte (devuelve null: decide ella).
 */

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Palabras que dicen «claro» / «oscuro». Las ambiguas («claro» en «un llamado a la acción claro») solo cuentan junto a una palabra de estilo.
const STRONG_LIGHT = /espacios? en blanco|white ?space|fondos? (blanco|claro|luminoso)|(white|light|bright) (background|theme)|luminos[oa]s?|airy|airead[oa]s?/g;
const STRONG_DARK = /fondos? (negro|oscuro)|(dark|black) (background|theme|mode)|estilo oscuro|tema oscuro|dark mode|nocturn[oa]s?/g;
const STYLE_LINE = /(estetica|estilo|diseno|apariencia|aspecto|look|aesthetic|style|design|visual|feel|tono visual)/;
const SOFT_LIGHT = /\b(limpi[oa]s?|claro|clara|claros|claras|clean|light|bright|minimalista)(?![\p{L}])/gu;
const SOFT_DARK = /\b(oscur[oa]s?|dark|sombri[oa]s?|cinematograficas?|elegante y oscur[oa])(?![\p{L}])/gu;

const STRONG_WEIGHT = 3;
const count = (re, text) => (text.match(re) ?? []).length;

/** 'light' | 'dark' | null según las palabras de estética del texto. Empate o nada → null. */
export function aestheticTone(text) {
  const folded = fold(text);
  // Una frase fuerte («fondo oscuro», «espacio en blanco») pesa más que una suave («limpio»): una sola fuerte le gana a dos suaves.
  let light = count(STRONG_LIGHT, folded) * STRONG_WEIGHT;
  let dark = count(STRONG_DARK, folded) * STRONG_WEIGHT;
  for (const line of folded.split(/\n|(?<=[.;!?])\s/)) {
    if (!STYLE_LINE.test(line)) continue;
    light += count(SOFT_LIGHT, line);
    dark += count(SOFT_DARK, line);
  }
  return light > dark ? 'light' : dark > light ? 'dark' : null;
}

/**
 * 6E-F · Y4: lo que el DUEÑO pidió con todas sus letras («fondo blanco», «estilo oscuro», «espacio en blanco»), leyendo solo lo que escribió
 * (la descripción y sus respuestas). El campo background que llena la IA no cuenta: la IA lee la ficha y copió «fondo azul marino» del material.
 * @returns {'light'|'dark'|null}
 */
export function ownerRequestedTone(text) {
  const folded = fold(text);
  const light = count(STRONG_LIGHT, folded);
  const dark = count(STRONG_DARK, folded);
  return light > dark ? 'light' : dark > light ? 'dark' : null;
}

/** La línea «TONE: light|dark» que el lector pone al final de un documento (null si falta). */
export function toneFromReading(text) {
  const m = /^TONE:\s*(light|dark)\b/im.exec(String(text ?? ''));
  return m ? m[1].toLowerCase() : null;
}

/** La línea «FOR: light|dark|any» de una imagen: sobre qué fondo está hecha. Un logo claro (FOR: dark) solo se lee sobre fondo oscuro. */
export function backgroundForFromReading(text) {
  const m = /^FOR:\s*(light|dark|any)\b/im.exec(String(text ?? ''));
  return m ? m[1].toLowerCase() : null;
}

/** El tono que gana en una lista de 'light'|'dark': solo si es mayoría estricta. */
export function majorityTone(tones) {
  const list = (tones ?? []).filter((t) => t === 'light' || t === 'dark');
  const light = list.filter((t) => t === 'light').length;
  const dark = list.length - light;
  return light > dark ? 'light' : dark > light ? 'dark' : null;
}

/**
 * @param {{ requested?: string, material?: string, docTones?: (string|null)[], brandBackground?: 'light'|'dark'|null }} input
 * @returns {{ base: 'light'|'dark'|null, source: 'pedido'|'estetica'|'piezas'|'marca'|'direccion', brandBgDemoted: boolean }}
 *   brandBgDemoted: el color de marca con papel de «fondo» era oscuro y el sitio salió claro: pinta bloques con peso, no el fondo.
 */
export function resolveBaseBackground({ requested, material, docTones, brandBackground = null }) {
  const demoted = (base) => brandBackground === 'dark' && base === 'light';
  if (requested === 'light' || requested === 'dark') return { base: requested, source: 'pedido', brandBgDemoted: demoted(requested) };
  const aesthetic = aestheticTone(material);
  if (aesthetic) return { base: aesthetic, source: 'estetica', brandBgDemoted: demoted(aesthetic) };
  const pieces = majorityTone(docTones);
  if (pieces) return { base: pieces, source: 'piezas', brandBgDemoted: demoted(pieces) };
  if (brandBackground) return { base: brandBackground, source: 'marca', brandBgDemoted: false };
  return { base: null, source: 'direccion', brandBgDemoted: false };
}

/**
 * ¿El fondo de una imagen es claro y opaco? `corners`: las 4 esquinas como [r, g, b, a] (0-255). Todas deben ser opacas y claras; una esquina
 * transparente (PNG recortado) o de color no cuenta. Es lo que el navegador mide al subir la imagen en el paso 2 (sin llamadas).
 */
export function cornersAreLight(corners) {
  if (!Array.isArray(corners) || corners.length !== 4) return false;
  return corners.every(([r, g, b, a]) => a >= 250 && (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 >= 0.88);
}
