/**
 * Restricción de paleta (2026-10-19, Samuel): los colores de la paleta genérica
 * de Tailwind (gray-100, blue-600…) pasan a los de la marca SIN IA. El tema de
 * cada dirección apaga la paleta (`--color-*: initial`); este mapeo corre antes,
 * sobre todo el proyecto, para que ningún sitio pierda colores de golpe.
 *
 *  - Grises (slate/gray/zinc/neutral/stone), por luminosidad: claro → muted /
 *    border / background, medio → muted-foreground, oscuro → foreground. En una
 *    dirección OSCURA se invierte (su foreground es claro).
 *  - Con significado: green/emerald/teal/lime → success, amber/yellow/orange →
 *    warning, red/rose → destructive. El resto (blue, indigo, violet, purple,
 *    pink, sky, cyan, fuchsia) es el acento por defecto de la IA → primary.
 *  - Tintes claros como opacidad del token (bg-green-50 → bg-success/10); la
 *    opacidad que la IA escribió manda. white y black se quedan.
 */

const NEUTRAL = new Set(['slate', 'gray', 'zinc', 'neutral', 'stone']);
const FAMILY = {
  green: 'success', emerald: 'success', teal: 'success', lime: 'success',
  amber: 'warning', yellow: 'warning', orange: 'warning',
  red: 'destructive', rose: 'destructive',
  blue: 'primary', indigo: 'primary', violet: 'primary', purple: 'primary', pink: 'primary', sky: 'primary', cyan: 'primary', fuchsia: 'primary',
};
const COLORS = [...NEUTRAL, ...Object.keys(FAMILY)].join('|');
const UTIL = 'bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|divide|outline|placeholder|fill|stroke|from|via|to|shadow|decoration|accent|caret';
// Una clase suelta: variantes (hover:, md:, [&>p]:), el !, la utilidad, el color, el tono y la opacidad.
const CLASS_RE = new RegExp(
  `(^|[\\s"'\`{(])((?:[\\w-]+:|\\[[^\\]\\s]+\\]:)*!?)(${UTIL})-(${COLORS})-(50|[1-9]00|950)(?:\\/(\\d{1,3}))?(?=$|[\\s"'\`})])`, 'g');

const SURFACE = new Set(['bg', 'from', 'via', 'to']);
const INK = new Set(['text', 'fill', 'stroke', 'decoration', 'caret', 'accent', 'placeholder']);

/** El token de un gris según lo claro que es y para qué se usa. */
function neutralToken(util, shade) {
  if (SURFACE.has(util)) return shade <= 200 ? 'muted' : shade <= 400 ? 'border' : shade <= 700 ? 'muted-foreground' : 'foreground';
  if (INK.has(util)) return shade <= 300 ? 'background' : shade <= 600 ? 'muted-foreground' : 'foreground';
  return shade <= 400 ? 'border' : shade <= 700 ? 'muted-foreground' : 'foreground';
}

/** Un color con significado: tintes claros como opacidad; texto claro = su "-foreground". */
function familyToken(util, token, shade) {
  if (INK.has(util)) return { token: shade <= 300 ? `${token}-foreground` : token, alpha: null };
  if (SURFACE.has(util)) {
    const alpha = shade <= 100 ? 10 : shade === 200 ? 20 : shade === 300 ? 40 : shade === 400 ? 70 : null;
    return { token, alpha };
  }
  return { token, alpha: shade <= 300 ? 30 : null };
}

/**
 * Cambia las clases de la paleta genérica por las de la marca.
 * @param {string} src
 * @param {{ dark?: boolean }} [opts] dirección oscura: los grises se invierten
 * @returns {{ text: string, count: number }}
 */
export function mapPaletteClasses(src, opts = {}) {
  let count = 0;
  const text = String(src ?? '').replace(CLASS_RE, (whole, lead, variants, util, color, shadeRaw, opacity) => {
    const shade = Number(shadeRaw);
    let token;
    let alpha = null;
    if (NEUTRAL.has(color)) {
      token = neutralToken(util, opts.dark ? 1000 - shade : shade);
    } else {
      ({ token, alpha } = familyToken(util, FAMILY[color], shade));
    }
    count++;
    const a = opacity ?? alpha;
    return `${lead}${variants}${util}-${token}${a ? `/${a}` : ''}`;
  });
  return { text, count };
}

/** ¿Quedan clases de la paleta genérica en el texto? */
export function hasPaletteClasses(src) {
  CLASS_RE.lastIndex = 0;
  const found = CLASS_RE.test(String(src ?? ''));
  CLASS_RE.lastIndex = 0;
  return found;
}
