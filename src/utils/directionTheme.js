/**
 * Aplica una dirección de arte a un proyecto (2026-10-14, Fase 1 · bloque 2a).
 *
 *  - Versión fijada en DESIGN.md: `- **Art direction:** editorial-serif@1`.
 *    Sin esa línea (proyectos viejos) no se aplica nada.
 *  - Tema de Tailwind 4 en un bloque marcado de index.css (`@theme`): toda la
 *    escala de radios y de sombras, fuentes, curva y duración. El preview lo
 *    inyecta como <style type="text/tailwindcss"> (server/compiler.js).
 *  - Contraste WCAG AA SIN tocar los colores de la marca (primary/accent): se
 *    ajustan los neutros (fondo, texto, apagado) y se elige el texto que va
 *    sobre la marca (`--brand-on-primary/-accent`); si ninguno pasa 4,5:1, la
 *    marca queda sólo para superficies y texto grande (3:1).
 *  - Reglas no medibles para el pedido, de la versión fijada.
 */
import {
  DIRECTIONS, CURRENT_VERSION, LABEL_MONO, MONO_TEXT, GLOBAL_NEVER, TEXT_NEVER, TYPE_RULES, PRECEDENCE, HEADER_H, TRAITS,
} from '../services/design/directions.js';
import { objectPlanInstruction } from './objectPlan.js';
import { clientPhotosWithRole } from './clientPhotos.js';
import { parseProductFacts } from './productFacts.js';
import { parseFontOverride } from './brandSheet.js';
import { HERO_FORMS, parseHeroForm } from './heroForms.js';
import { sectionFormsNote } from './sectionForms.js';

export const THEME_START = '/* design-direction:theme:start */';
/** Los colores con nombre corto de shadcn (bg-primary, border-border…), conectados en el @theme. */
export const SHADCN_COLORS = ['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground', 'primary',
  'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent', 'accent-foreground',
  'destructive', 'destructive-foreground', 'border', 'input', 'ring'];
export const THEME_END = '/* design-direction:theme:end */';
const THEME_RE = /\/\* design-direction:theme:start \*\/[\s\S]*?\/\* design-direction:theme:end \*\/\n?/g;

/** `{ id, version }` desde DESIGN.md, o null. */
export function parseArtDirection(designMd) {
  const m = /\*\*Art direction:\*\*\s*([a-z-]+)@(\d+)/i.exec(String(designMd ?? ''));
  if (!m) return null;
  const dir = DIRECTIONS[m[1].toLowerCase()];
  const v = dir?.versions[m[2]];
  return v ? { id: m[1].toLowerCase(), version: Number(m[2]), spec: v } : null;
}

/** Spec de la versión actual de una dirección (o de la por defecto). */
export function currentDirection(id) {
  const key = DIRECTIONS[id] ? id : 'minimal-swiss';
  return { id: key, version: CURRENT_VERSION, spec: DIRECTIONS[key].versions[CURRENT_VERSION] };
}

// ---------------------------------------------------------------- contraste

const parseHsl = (s) => {
  const m = /(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%/.exec(String(s ?? ''));
  return m ? { h: Number(m[1]), s: Number(m[2]), l: Number(m[3]) } : null;
};
const fmtHsl = ({ h, s, l }) => `${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%`;

function hslToRgb({ h, s, l }) {
  const S = s / 100, L = l / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
const luminance = (hsl) => {
  const [r, g, b] = hslToRgb(hsl).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Razón de contraste WCAG entre dos colores HSL. */
export function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Mueve la luminosidad de `fg` (alejándola de `bg`) hasta llegar a `min`. */
function pushApart(fg, bg, min) {
  if (contrastRatio(fg, bg) >= min) return fg;
  const darker = luminance(bg) > 0.18;
  const next = { ...fg };
  for (let i = 0; i < 100 && contrastRatio(next, bg) < min; i++) {
    next.l = Math.max(0, Math.min(100, next.l + (darker ? -1 : 1)));
  }
  return next;
}

/**
 * Paleta con contraste AA. Los colores de marca no cambian.
 * @param {{ var: string, hsl: string }[]} palette
 * @returns {{ palette: { var: string, hsl: string }[], onPrimary: string, onAccent: string, notes: string[] }}
 */
export function ensureContrast(palette) {
  const get = (v) => parseHsl(palette.find((p) => p.var === v)?.hsl);
  const bg = get('--brand-bg'), primary = get('--brand-primary'), accent = get('--brand-accent');
  let fg = get('--brand-fg'), muted = get('--brand-muted');
  const notes = [];
  if (bg && fg) fg = pushApart(fg, bg, 4.5);
  if (bg && muted) muted = pushApart(muted, bg, 4.5);
  // 6D-L/2: también contra la superficie teñida más fuerte (--secondary = fondo ±6 de luminosidad): el texto sobre secciones y
  // tarjetas teñidas bajaba a 3,5–4,1:1 aunque pasara contra el fondo liso.
  if (bg) {
    const surface = { ...bg, l: Math.min(100, Math.max(0, bg.l + (bg.l < 50 ? 6 : -6))) };
    if (fg) fg = pushApart(fg, surface, 4.5);
    if (muted) muted = pushApart(muted, surface, 4.5);
  }
  const light = { h: 0, s: 0, l: 98 }, dark = bg && fg && luminance(fg) < luminance(bg) ? fg : { h: 0, s: 0, l: 9 };
  const onColor = (c, name) => {
    if (!c) return fmtHsl(light);
    const best = [light, dark].sort((p, q) => contrastRatio(q, c) - contrastRatio(p, c))[0];
    if (contrastRatio(best, c) < 4.5) {
      notes.push(`${name} (brand color, unchanged) does not reach 4.5:1 with any text: use it only for surfaces, borders and large headings (3:1), never behind small text.`);
    }
    return fmtHsl(best);
  };
  const onPrimary = onColor(primary, '--brand-primary');
  const onAccent = onColor(accent, '--brand-accent');
  // La marca CONTRA el fondo (2b, 2026-10-14): azul marino sobre fondo oscuro
  // no sirve como texto ni como acento fino; sólo como superficie (botón,
  // bloque) con su texto encima.
  const onBg = (c, name) => {
    const ok = !c || !bg || contrastRatio(c, bg) >= 3;
    if (!ok) notes.push(`${name} (brand color, unchanged) is too close to the background: never use it as text, icons or thin accents on --brand-bg; only as a filled surface (buttons, blocks) with hsl(var(${name === '--brand-primary' ? '--brand-on-primary' : '--brand-on-accent'})) text.`);
    return ok;
  };
  const primaryOnBg = onBg(primary, '--brand-primary');
  const accentOnBg = onBg(accent, '--brand-accent');
  const out = palette.map((p) => {
    if (p.var === '--brand-fg' && fg) return { ...p, hsl: fmtHsl(fg) };
    if (p.var === '--brand-muted' && muted) return { ...p, hsl: fmtHsl(muted) };
    return p;
  });
  return { palette: out, onPrimary, onAccent, primaryOnBg, accentOnBg, notes };
}

/** Luminancia relativa de un color HSL en texto ("210 40% 96%"). */
export function hslLuminance(s) {
  const c = parseHsl(s);
  return c ? luminance(c) : 1;
}

// ------------------------------------------------------------------ fuentes

const fontFamilyParam = (family) => encodeURIComponent(family).replace(/%20/g, '+');

/** Familias y pesos de una pareja, con un ancho opcional (Archivo condensado). */
function familySpecs(pair) {
  const byFamily = new Map();
  for (const role of [pair.heading, pair.body]) {
    const e = byFamily.get(role.family) ?? { weights: new Set(), widths: new Set() };
    role.weights.forEach((w) => e.weights.add(w));
    e.widths.add(role.width ?? 100);
    byFamily.set(role.family, e);
  }
  return byFamily;
}

/** Hoja de Google Fonts de la pareja (+ la mono de etiquetas sólo con sus caracteres). */
export function directionFontHrefs(pair) {
  const parts = [];
  for (const [family, e] of familySpecs(pair)) {
    const weights = [...e.weights].sort((a, b) => a - b);
    const widths = [...e.widths].sort((a, b) => a - b);
    if (widths.length === 1 && widths[0] === 100) {
      parts.push(`family=${fontFamilyParam(family)}:wght@${weights.join(';')}`);
    } else {
      // Ejes wdth,wght: una tupla por combinación que se usa.
      const tuples = [];
      for (const role of [pair.heading, pair.body].filter((r) => r.family === family)) {
        for (const w of role.weights) tuples.push(`${role.width ?? 100},${w}`);
      }
      parts.push(`family=${fontFamilyParam(family)}:wdth,wght@${[...new Set(tuples)].sort().join(';')}`);
    }
  }
  const mono = pair.mono ?? LABEL_MONO;
  // `full`: la letra de acento es manuscrita y va completa (minúsculas incluidas), no solo con los caracteres de las etiquetas.
  const monoHref = `https://fonts.googleapis.com/css2?family=${fontFamilyParam(mono.family)}:wght@${mono.weight}` +
    `${mono.full ? '' : `&text=${encodeURIComponent(MONO_TEXT)}`}&display=swap`;
  return { main: `https://fonts.googleapis.com/css2?${parts.join('&')}&display=swap`, mono: monoHref, monoFamily: mono.family };
}

/** Pesos totales de las dos familias (la regla dice máximo 3). */
export function pairWeightCount(pair) {
  let n = 0;
  for (const [, e] of familySpecs(pair)) n += e.weights.size;
  return n;
}

// -------------------------------------------------------------------- tema

const stack = (family, kind) => `'${family}', ${kind === 'serif' ? 'ui-serif, Georgia, serif' : kind === 'mono' ? 'ui-monospace, monospace' : 'ui-sans-serif, system-ui, sans-serif'}`;
const SERIF = /serif|garamond|lora|young/i;

/** Barra de desplazamiento de la dirección. */
function scrollbarCss(sb) {
  if (!sb) return [];
  const thumb = sb.thumb === 'primary' ? 'hsl(var(--brand-primary) / 0.75)' : 'hsl(var(--brand-fg) / 0.35)';
  const hover = sb.thumb === 'primary' ? 'hsl(var(--brand-primary))' : 'hsl(var(--brand-fg) / 0.55)';
  return [
    `html { scrollbar-width: ${parseInt(sb.width, 10) <= 6 ? 'thin' : 'auto'}; scrollbar-color: ${thumb} hsl(var(--brand-bg)); }`,
    `::-webkit-scrollbar { width: ${sb.width}; height: ${sb.width}; }`,
    '::-webkit-scrollbar-track { background: hsl(var(--brand-bg)); }',
    `::-webkit-scrollbar-thumb { background: ${thumb}; border-radius: ${sb.radius}; border: 2px solid hsl(var(--brand-bg)); }`,
    `::-webkit-scrollbar-thumb:hover { background: ${hover}; }`,
  ];
}

/** Los colores con significado que el tema define (afinados a cada marca). */
export const SEMANTIC_COLORS = ['success', 'success-foreground', 'warning', 'warning-foreground', 'info', 'info-foreground'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * 2026-10-19 (Samuel): muted / border / secondary salen de la marca (antes, los
 * grises fijos de index.css: una banda gris clara en una dirección oscura), y
 * success / warning / info afinados a su paleta (mismo brillo y viveza que el
 * principal), para que el mapeo sin IA de la paleta genérica conserve el significado.
 */
function brandNeutrals(contrast) {
  const get = (v) => parseHsl(contrast?.palette?.find((c) => c.var === v)?.hsl);
  const bg = get('--brand-bg');
  if (!bg) return [];
  const dark = bg.l < 50;
  const shift = (d) => fmtHsl({ ...bg, l: clamp(bg.l + (dark ? d : -d), 0, 100) });
  const sat = clamp(get('--brand-primary')?.s ?? 60, 40, 75);
  const lum = dark ? 62 : 36;
  const onTone = dark ? fmtHsl(bg) : '0 0% 100%';
  return [
    `  --muted: ${shift(4)};`,
    `  --secondary: ${shift(6)};`,
    `  --secondary-foreground: var(--brand-fg);`,
    `  --border: ${shift(12)};`,
    `  --input: ${shift(12)};`,
    `  --success: 150 ${sat}% ${lum}%;`,
    `  --success-foreground: ${onTone};`,
    `  --warning: 36 ${clamp(sat + 15, 55, 90)}% ${lum + (dark ? 0 : 4)}%;`,
    `  --warning-foreground: ${onTone};`,
    `  --info: 205 ${sat}% ${lum}%;`,
    `  --info-foreground: ${onTone};`,
  ];
}

/** Bloque `@theme` + base para index.css. */
export function buildThemeCss(direction, pairIndex, contrast) {
  const { spec, id, version } = direction;
  const t = spec.theme;
  const pair = spec.fonts[pairIndex] ?? spec.fonts[0];
  const mono = pair.mono ?? LABEL_MONO;
  const headingKind = SERIF.test(pair.heading.family) && !/sans/i.test(pair.heading.family) ? 'serif' : 'sans';
  const shadows = t.shadows === 'glow'
    ? ['  --shadow-sm: 0 0 12px hsl(var(--brand-primary) / 0.25);', '  --shadow-md: 0 0 24px hsl(var(--brand-primary) / 0.35);', '  --shadow-lg: 0 0 48px hsl(var(--brand-primary) / 0.4);']
    : t.shadows === 'soft'
      ? ['  --shadow-sm: 0 2px 8px hsl(var(--brand-fg) / 0.06);', '  --shadow-md: 0 8px 24px hsl(var(--brand-fg) / 0.08);']
      : [];
  const width = pair.heading.width && pair.heading.width !== 100 ? `  font-stretch: ${pair.heading.width}%;` : '';
  return [
    THEME_START,
    `/* ${id}@${version} — generado por Wyrd: no editar a mano (los cambios pedidos van en DESIGN.md). */`,
    '@theme {',
    '  --radius-*: initial;',
    ...Object.entries(t.radius).map(([k, v]) => `  --radius-${k}: ${v};`),
    '  --shadow-*: initial;',
    ...shadows,
    `  --font-display: ${stack(pair.heading.family, headingKind)};`,
    `  --font-sans: ${stack(pair.body.family, 'sans')};`,
    `  --font-mono: ${stack(mono.family, 'mono')};`,
    `  --ease-brand: ${t.ease};`,
    `  --default-transition-duration: ${t.hoverMs}ms;`,
    `  --default-transition-timing-function: ${t.ease};`,
    '}',
    ':root {',
    `  --brand-on-primary: ${contrast.onPrimary};`,
    `  --brand-on-accent: ${contrast.onAccent};`,
    `  --direction-enter-ms: ${t.enterMs}ms;`,
    `  --direction-text-width: ${t.textWidth};`,
    // Botones (2c): el Button del tema y el revisor usan estas dos; el menú fijo, --header-h.
    `  --radius-button: ${t.buttonRadius};`,
    `  --radius-icon-button: ${t.iconButtonRadius};`,
    `  --header-h: ${HEADER_H};`,
    // Tratamiento de foto de la dirección (catálogo): lo usa BrandPhoto.
    `  --photo-filter: ${t.photo.filter};`,
    `  --photo-duotone: ${t.photo.duotone};`,
    // Velo (2026-10-16): fondo controlado detrás del texto sobre foto, para que
    // el contraste no dependa de la foto. Velo = el tono oscuro de la marca;
    // el texto encima, el claro (en una dirección oscura, al revés).
    `  --veil-color: var(--brand-${TRAITS[id]?.dark ? 'bg' : 'fg'});`,
    `  --on-veil: var(--brand-${TRAITS[id]?.dark ? 'fg' : 'bg'});`,
    `  --veil-strength: ${t.photo.veil ?? 0.62};`,
    '}',
    // P1 (2026-10-17, Pan de Casa): el Button de la plantilla pinta con los colores
    // de shadcn (--primary = azul marino por defecto); aquí pasan a ser la marca.
    // :root:root gana al :root de index.css.
    ':root:root {',
    '  --primary: var(--brand-primary);',
    '  --primary-foreground: var(--brand-on-primary);',
    '  --ring: var(--brand-primary);',
    // 2026-10-19 (Samuel): los nombres cortos de shadcn (bg-background, text-muted-foreground…)
    // son los de la marca: lo que la IA y las piezas de Wyrd escriben de forma natural.
    '  --background: var(--brand-bg);',
    '  --foreground: var(--brand-fg);',
    '  --card: var(--brand-bg);',
    '  --card-foreground: var(--brand-fg);',
    '  --popover: var(--brand-bg);',
    '  --popover-foreground: var(--brand-fg);',
    '  --muted-foreground: var(--brand-muted);',
    '  --accent: var(--brand-accent);',
    '  --accent-foreground: var(--brand-on-accent);',
    ...brandNeutrals(contrast),
    '}',
    // Tailwind 4 (preview y publicado) ignora tailwind.config.js: sin esto, bg-primary,
    // bg-background o border-border no existen y el elemento sale transparente (carrito K5).
    // 2026-10-19 (Samuel): la paleta genérica se APAGA (gray-100, blue-600… no pintan nada);
    // quedan los colores de la marca, los de shadcn, los semánticos y white/black.
    '@theme inline {',
    '  --color-*: initial;',
    ...[...SHADCN_COLORS, ...SEMANTIC_COLORS].map((c) => `  --color-${c}: hsl(var(--${c}));`),
    '  --color-white: #fff;',
    '  --color-black: #000;',
    '}',
    '@layer base {',
    '  h1, h2, h3 {',
    '    font-family: var(--font-display);',
    `    letter-spacing: ${t.display.tracking};`,
    '    text-wrap: balance;',
    '    hyphens: manual;',
    width,
    t.display.uppercase ? '    text-transform: uppercase;\n    line-height: 0.95;' : '',
    '  }',
    // Mayúsculas: interlínea .95 SIEMPRE, mire o no el texto (MÉXICO, ÉXITO).
    '  :is(h1, h2, h3).uppercase, :is(h1, h2, h3)[class*="uppercase"] { line-height: 0.95; }',
    '  p { max-width: var(--direction-text-width); }',
    // Un párrafo con tope de ancho dentro de un bloque centrado se centra también (si no, queda pegado a la izquierda y su texto se ve corrido).
    // En la capa base: cualquier margen explícito de Tailwind (ml-*, mr-*, mx-*) sigue ganando.
    '  :is(.text-center, [class*="text-center"]) p, p:is(.text-center, [class*="text-center"]) { margin-inline: auto; }',
    '}',
    // Barra de desplazamiento con el estilo del sitio (Chrome/Edge/Safari y Firefox).
    ...scrollbarCss(t.scrollbar),
    THEME_END,
  ].filter((l) => l !== '').join('\n');
}

/** Reemplaza (o añade) el bloque del tema en index.css. */
export function injectThemeCss(css, themeCss) {
  const stripped = String(css ?? '').replace(THEME_RE, '').trimEnd();
  return `${stripped}\n\n${themeCss}\n`;
}

/** Sólo el contenido `@theme {…}` del bloque, para el preview. */
export function extractThemeForPreview(css) {
  const block = String(css ?? '').match(THEME_RE)?.[0];
  if (!block) return { theme: '', rest: css };
  return { theme: block, rest: String(css).replace(THEME_RE, '') };
}

// ------------------------------------------- tema propio: src/theme.css
//
// Una sola fuente de verdad (Samuel, 2026-10-15): DESIGN.md manda. De ahí se
// genera src/theme.css (variables de marca, texto sobre la marca, tema de
// Tailwind 4 de la dirección y cableado de body/titulares). El constructor no
// puede escribirlo y index.css no puede declarar variables de marca ni @theme:
// para cambiar un color se cambia la tabla de DESIGN.md y el tema se regenera.

export const THEME_FILE = 'src/theme.css';
export const THEME_IMPORT = "@import './theme.css';";
const BRAND_VARS = ['--brand-bg', '--brand-fg', '--brand-primary', '--brand-accent', '--brand-muted'];

/** Paleta de la tabla de DESIGN.md (`| \`--brand-bg\` | \`221 30% 7%\` |`), o null si falta alguna. */
/** ¿La paleta de DESIGN.md es oscura (fondo con poca luz)? Para invertir los grises al mapear. */
export function isDarkDesign(designMd) {
  const bg = parseDesignPalette(designMd)?.find((c) => c.var === '--brand-bg');
  const l = parseHsl(bg?.hsl)?.l;
  return typeof l === 'number' && l < 50;
}

export function parseDesignPalette(designMd) {
  const found = new Map();
  for (const m of String(designMd ?? '').matchAll(/\|\s*`?(--brand-[a-z]+)`?\s*\|\s*`?(-?[\d.]+\s+[\d.]+%\s+[\d.]+%)`?\s*\|/g)) {
    if (!found.has(m[1])) found.set(m[1], m[2].trim());
  }
  if (!BRAND_VARS.every((v) => found.has(v))) return null;
  return BRAND_VARS.map((v) => ({ var: v, hsl: found.get(v) }));
}

/** Índice de la pareja de letras de la dirección según "Headings:" de DESIGN.md (0 si no cuadra). */
export function pairIndexFromDesign(designMd, spec) {
  const heading = /\*\*Headings:\*\*\s*([^\n]+)/.exec(String(designMd ?? ''))?.[1]?.trim();
  const i = spec.fonts.findIndex((p) => p.heading.family === heading);
  return i === 1 ? 1 : 0;
}

/**
 * Contenido de src/theme.css desde DESIGN.md, o null si DESIGN.md no tiene
 * dirección fijada o su paleta no se puede leer (entonces no se toca nada).
 */
export function buildThemeFile(designMd) {
  const direction = parseArtDirection(designMd);
  const palette = parseDesignPalette(designMd);
  if (!direction || !palette) return null;
  const contrast = ensureContrast(palette);
  const pairIndex = pairIndexFromDesign(designMd, direction.spec);
  applyUserOverrides(direction, parseUserOverrides(designMd));
  const pair = direction.spec.fonts[pairIndex];
  const mono = pair.mono ?? LABEL_MONO;
  return [
    `/* Generado por Wyrd desde DESIGN.md (${direction.id}@${direction.version}). NO editar: para cambiar`,
    '   un color, letra o esquina se cambia DESIGN.md y este archivo se regenera solo. */',
    ':root {',
    ...contrast.palette.map((c) => `  ${c.var}: ${c.hsl};`),
    '}',
    '@layer base {',
    '  body {',
    '    background-color: hsl(var(--brand-bg));',
    '    color: hsl(var(--brand-fg));',
    `    font-family: ${stack(pair.body.family, 'sans')};`,
    '    -webkit-font-smoothing: antialiased;',
    '  }',
    `  code, kbd, pre, samp { font-family: ${stack(mono.family, 'mono')}; }`,
    '}',
    buildThemeCss(direction, pairIndex, contrast),
    '',
  ].join('\n');
}

/**
 * Cambios que el usuario pidió, en formato que Wyrd entiende (2c, 2026-10-15):
 *   ## User overrides
 *   - radius: 12px
 *   - shadows: off
 * Ganan a la dirección. Hoy: esquinas, sombras y letras de la marca (los colores van en la tabla).
 *   - fonts: Montserrat 900 / Nunito Sans 400   (ficha de marca del cliente, 6D-1; «-» = la de la dirección)
 */
export function parseUserOverrides(designMd) {
  const section = /## User overrides\s*\n([\s\S]*?)(\n## |\s*$)/.exec(String(designMd ?? ''))?.[1] ?? '';
  const out = {};
  const radius = /^\s*-\s*radius:\s*(\d+(?:\.\d+)?(?:px|rem))\s*$/im.exec(section)?.[1];
  if (radius) out.radius = radius;
  const shadows = /^\s*-\s*shadows:\s*(on|off)\s*$/im.exec(section)?.[1];
  if (shadows) out.shadows = shadows.toLowerCase() === 'on';
  const fonts = parseFontOverride(section);
  if (fonts) out.fonts = fonts;
  return out;
}

/**
 * La pareja de letras de la dirección con las de la marca encima (6D-1). Titular: un solo peso (el de la marca); texto: 400 y 600
 * (negritas reales), nunca más de 3 pesos entre las dos familias. Sin ancho especial: las de la marca no lo traen.
 * @param {{ heading: object, body: object, mono?: object }} pair
 * @param {{ heading?: { family: string, weight: number }, body?: { family: string, weight: number } } | null | undefined} override
 */
export function applyFontOverride(pair, override) {
  if (!override || (!override.heading && !override.body)) return pair;
  const heading = override.heading ? { family: override.heading.family, weights: [override.heading.weight] } : pair.heading;
  const body = override.body
    ? { family: override.body.family, weights: [...new Set([override.body.weight, 600])].sort((a, b) => a - b).slice(0, 2) }
    : pair.body;
  return { ...pair, heading, body };
}



/** Aplica los cambios del usuario a una copia del spec de la dirección. */
function applyUserOverrides(direction, overrides) {
  const theme = { ...direction.spec.theme };
  if (overrides.radius) {
    theme.radius = Object.fromEntries(Object.keys(theme.radius).map((k) => [k, overrides.radius]));
    theme.buttonRadius = overrides.radius;
  }
  if (overrides.shadows === false) theme.shadows = false;
  if (overrides.shadows === true && !theme.shadows) theme.shadows = 'soft';
  // Letras de la marca: reemplazan la pareja en TODAS las posiciones (el índice sale de DESIGN.md y puede no coincidir).
  const fonts = overrides.fonts ? direction.spec.fonts.map((pair) => applyFontOverride(pair, overrides.fonts)) : direction.spec.fonts;
  direction.spec = { ...direction.spec, theme, fonts };
  return direction;
}

/** Quita bloques `@theme {…}` contando llaves. */
function stripThemeAtRules(css) {
  let out = '';
  let i = 0;
  const src = String(css ?? '');
  while (i < src.length) {
    const at = src.indexOf('@theme', i);
    if (at === -1) { out += src.slice(i); break; }
    const open = src.indexOf('{', at);
    if (open === -1) { out += src.slice(i); break; }
    let depth = 0;
    let end = open;
    for (; end < src.length; end++) {
      if (src[end] === '{') depth++;
      else if (src[end] === '}' && --depth === 0) break;
    }
    out += src.slice(i, at);
    i = end + 1;
  }
  return out;
}

/**
 * index.css sin nada que le toque al tema: variables de marca, @theme,
 * bloques marcados del brief y de la dirección; con el import de theme.css
 * arriba. `removed` dice qué se quitó (para la consola).
 */
export function cleanIndexCss(css) {
  const removed = [];
  let out = String(css ?? '');
  const before = out;
  out = out.replace(THEME_RE, '');
  out = out.replace(/\/\* design-brief:base:start \*\/[\s\S]*?\/\* design-brief:base:end \*\/\n?/g, '');
  if (out !== before) removed.push('bloques del tema');
  const noTheme = stripThemeAtRules(out);
  if (noTheme !== out) removed.push('@theme');
  out = noTheme;
  const vars = out.match(/^[ \t]*--brand-[\w-]+\s*:[^;]*;[ \t]*(\/\*.*?\*\/)?[ \t]*\r?\n?/gm) ?? [];
  if (vars.length > 0) {
    removed.push(`${vars.length} variables de marca`);
    out = out.replace(/^[ \t]*--brand-[\w-]+\s*:[^;]*;[ \t]*(\/\*.*?\*\/)?[ \t]*\r?\n?/gm, '');
  }
  // Selectores que quedaron vacíos (p. ej. `:root {}` sólo con marca).
  out = out.replace(/:root\s*\{\s*\}\s*\n?/g, '');
  out = out.replace(/^[ \t]*@import\s+['"]\.\/theme\.css['"];[ \t]*\r?\n?/gm, '');
  out = `${THEME_IMPORT}\n${out.replace(/^\s*\n/, '').trimEnd()}\n`;
  return { css: out, removed };
}

// ---------------------------------------------------------- reglas al pedido

/** Cambios pedidos por el usuario, anotados en DESIGN.md (bloque 2c los escribe). */
function userOverrides(designMd) {
  const m = /## User overrides\s*\n([\s\S]*?)(\n## |\s*$)/.exec(String(designMd ?? ''));
  if (!m) return [];
  return m[1].split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim()).filter((l) => l && !/^\(none/i.test(l));
}

/** Lo que el revisor comprobará, dicho a la IA antes (catálogo `lint`). */
function lintRulesForNote(lint) {
  if (!lint) return [];
  return [
    ...(lint.shadows ? [] : ['No shadows at all in this direction (no shadow-*, drop-shadow-*, boxShadow).']),
    ...(lint.rounded === false ? ['No rounded corners on blocks, cards or images in this direction (no rounded-md/lg/xl…); buttons take the theme radius.'] : []),
    ...(lint.gradients ? [] : ['No gradients in this direction (no bg-gradient-*, bg-linear-*, linear-gradient()).']),
    ...(lint.centeredHeadings ? [] : ['Headings (h1, h2) are never text-center in this direction.']),
    ...(lint.pureBW ? [] : ['Never pure white or black (no text-white, bg-black, #fff, #000): use the brand fg/bg tokens.']),
    'Never Tailwind palette colors (gray-100, blue-600…), never hard-coded hex/hsl/rgb colors, never emojis as icons, never Inter or Space Grotesk as your own choice (a font named by the brand material is respected).',
  ];
}

/** Reglas de la dirección fijada para el planificador y el constructor. '' si no hay. */
export function buildDirectionNote(files) {
  const designMd = files.get('DESIGN.md') ?? '';
  const d = parseArtDirection(designMd);
  if (!d) return '';
  const s = d.spec;
  const lines = [
    `ART DIRECTION ${d.id}@${d.version} — the site's look is defined by this; follow it in EVERY section, not only the hero.`,
    'Tokens are already in the Tailwind theme (radius, shadows, fonts, easing): use the normal utilities (rounded-*, shadow-*, font-display, font-sans, font-mono, ease-[var(--ease-brand)]); never hard-code other radii, shadows, fonts or hex colors.',
    'Text on the brand colors uses hsl(var(--brand-on-primary)) / hsl(var(--brand-on-accent)).',
    'Colors, fonts and radii live in src/theme.css, GENERATED from DESIGN.md: never write src/theme.css, never declare --brand-* variables or @theme in index.css, never hard-code colors. To change a brand color (e.g. the user asks for neon green), edit the Palette table in DESIGN.md and add the change under "User overrides"; the theme regenerates itself.',
    'Buttons: never put rounded-* or borderRadius on <Button>, <button> or button-like links: they take var(--radius-button) (icon-only buttons: var(--radius-icon-button)) from the theme.',
    'The fixed header uses h-[var(--header-h)]; anything absolute/fixed near the top of the first section uses top-[var(--header-h)] (or calc(var(--header-h)+…)) so nothing covers the logo or the nav.',
    'User overrides the theme understands (under "## User overrides" in DESIGN.md): "- radius: 12px" and "- shadows: off" / "- shadows: on".',
    ...lintRulesForNote(s.lint),
    'Photos: EVERY photo goes through BrandPhoto from @/kits/escena/BrandPhoto (direction treatment); never a bare <img> except logos.',
    objectPlanInstruction(d.id, clientPhotosWithRole(designMd, 'screenshot').length, parseProductFacts(designMd)),
    // 6D-4b: si DESIGN.md trae la forma de portada de esta propuesta, esa regla manda sobre la fija de la dirección (proyectos viejos no la traen).
    parseHeroForm(designMd) ? `Hero: build EXACTLY the hero form chosen in DESIGN.md (Composition, "Hero form"): ${HERO_FORMS[parseHeroForm(designMd)]} The direction only sets its tone (type, color, radii, motion).` : `Hero: ${s.hero.rule}`,
    'Hero rules describe a STATIC hero; inside a ScrollScenes film they apply to EACH scene (its own title, its own visual), never as one layer pinned over all scenes.',
    'FIRST SCREEN FITS: in the hero (and in every scene of a film) the headline and the main action are visible without scrolling on a 1366×768 laptop. Visuals (phones, devices, cards, photos) are sized against the viewport — max-h-[55svh] or h-[min(600px,55svh)] — never a fixed pixel height above 560px that pushes the title below the fold. Inside ScrollScenes the stage already fits each visual: do not repeat the scene label inside the visual.',
    'Composition:', ...s.composition.map((x) => `- ${x}`),
    // 6D-4b-2: la versión 2 no dicta la forma de cada sección: trae la caja de formas con el orden de preferencia de la dirección.
    ...(s.sections
      ? ['Sections:', ...Object.entries(s.sections).map(([k, v]) => `- ${k}: ${v}`)]
      : [...sectionFormsNote(s.sectionPrefs), 'Menu and footer of this direction:', `- nav: ${s.chrome.nav}`, `- footer: ${s.chrome.footer}`]),
    'Never in this direction:', ...s.never.map((x) => `- ${x}`),
    'Never in any site:', ...GLOBAL_NEVER.map((x) => `- ${x}`), ...TEXT_NEVER.map((x) => `- ${x}`),
    'Typography:', ...TYPE_RULES.map((x) => `- ${x}`),
    `Material: ${s.assets.needs} Without it: ${s.assets.planB}`,
  ];
  if (s.performance) lines.push(`Performance budget: ${s.performance}`);
  if (s.mobile) lines.push(`Mobile: ${s.mobile}`);
  lines.push(PRECEDENCE);
  const overrides = userOverrides(designMd);
  if (overrides.length > 0) lines.push('User overrides (win over the direction):', ...overrides.map((x) => `- ${x}`));
  return lines.join('\n');
}
