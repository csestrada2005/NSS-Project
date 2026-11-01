/**
 * brandSheet — la «ficha de marca» (2026-10-27, bloque 6D-1, diseño «Wyrd compone desde el material del cliente»).
 *
 * El cliente trae material (PDF del manual, brief, imágenes). Wyrd lo lee UNA vez (AttachmentReader) y la IA del brief llena una
 * ficha: colores con HEX, tipografías, claim, público, secciones pedidas, campos del formulario, reglas del logo y lo prohibido.
 * Aquí está TODO lo que no es IA, para que lo que entra al sitio sea verificable:
 *  - Un color sólo cuenta si su HEX está ESCRITO en el material leído (la IA elige cuál es el principal; no inventa el código).
 *  - Una tipografía o un claim sólo cuentan si aparecen en el texto del material.
 *  - Una tipografía de paga se sustituye por una gratis parecida (tabla corta, revisada por una persona) y se avisa; una gratis
 *    que Wyrd conoce se usa tal cual; una que no se conoce NO se inventa: queda la de la dirección y se avisa.
 *  - Los colores pasan a HSL con la misma forma que el resto de la paleta ("210 40% 96%").
 * Sin material (ficha vacía) nada de esto se ejecuta: el proyecto sale igual que antes.
 */

const HEX6 = /^#?([0-9a-f]{6})$/i;
const ROLES = new Set(['primary', 'accent', 'background', 'text', 'other']);

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** «#081F2C» → «206 60% 11%» (canales HSL sin envoltorio, como el resto de la paleta). */
export function hexToHsl(hex) {
  const m = HEX6.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  return `${h} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

/** Saturación HSL (0–1) de un HEX: para elegir el color de marca entre grises y blancos. */
const saturationOf = (hex) => Number(String(hexToHsl(hex) ?? '0 0%').split(' ')[1].replace('%', '')) / 100;

const clip = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (v, max, each) => (Array.isArray(v) ? v.map((x) => clip(x, each)).filter(Boolean).slice(0, max) : []);

/**
 * Valida lo que la IA devolvió contra el TEXTO del material. Devuelve la ficha limpia, o null si no quedó nada.
 * @param {unknown} raw  `brand_sheet` del brief
 * @param {string} note  el material leído (lo que se le dio a la IA)
 * @returns {null | { colors: {hex: string, role: string, name: string}[], fonts: {name: string, role: 'heading'|'body', weight: number|null}[],
 *   claim: string, audience: string, sections: string[], form_fields: string[], logo_rules: string, avoid: string[], dropped: string[] }}
 */
export function normalizeBrandSheet(raw, note) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const text = String(note ?? '');
  const lower = text.toLowerCase();
  const folded = fold(text);
  const dropped = [];
  const colors = [];
  for (const c of Array.isArray(raw.colors) ? raw.colors : []) {
    const m = HEX6.exec(String(c?.hex ?? '').trim());
    if (!m) continue;
    const hex = `#${m[1].toLowerCase()}`;
    if (!lower.includes(m[1].toLowerCase())) { dropped.push(hex); continue; } // el HEX no está escrito en el material: no se acepta
    if (colors.some((x) => x.hex === hex)) continue;
    colors.push({ hex, role: ROLES.has(c?.role) ? c.role : 'other', name: clip(c?.name, 40) });
  }
  const fonts = [];
  for (const f of Array.isArray(raw.fonts) ? raw.fonts : []) {
    const name = clip(f?.name, 40);
    if (!name || !folded.includes(fold(name))) { if (name) dropped.push(name); continue; }
    const role = f?.role === 'body' ? 'body' : 'heading';
    if (fonts.some((x) => x.role === role)) continue;
    const weight = Number.isInteger(f?.weight) && f.weight >= 100 && f.weight <= 900 ? f.weight : null;
    fonts.push({ name, role, weight });
  }
  let claim = clip(raw.claim, 120);
  if (claim && !folded.includes(fold(claim))) { dropped.push(claim); claim = ''; }
  const sheet = {
    colors: colors.slice(0, 8), fonts: fonts.slice(0, 2), claim,
    audience: clip(raw.audience, 160), sections: list(raw.sections, 12, 60), form_fields: list(raw.form_fields, 10, 40),
    logo_rules: clip(raw.logo_rules, 240), avoid: list(raw.avoid, 8, 100), dropped,
  };
  const empty = sheet.colors.length + sheet.fonts.length + sheet.sections.length + sheet.form_fields.length + sheet.avoid.length === 0
    && !sheet.claim && !sheet.audience && !sheet.logo_rules;
  return empty ? null : sheet;
}

/**
 * Qué HEX son el principal y el acento: el rol que dijo la IA, y si no, los colores con más viveza (un gris o un blanco no es
 * «el color de la marca»). Sólo entre los que están escritos en el material.
 * @returns {{ primary: string | null, accent: string | null }}
 */
export function pickBrandColors(sheet) {
  const colors = sheet?.colors ?? [];
  const byRole = (role) => colors.find((c) => c.role === role)?.hex ?? null;
  const vivid = [...colors].sort((a, b) => saturationOf(b.hex) - saturationOf(a.hex)).filter((c) => saturationOf(c.hex) >= 0.15);
  const primary = byRole('primary') ?? vivid[0]?.hex ?? colors[0]?.hex ?? null;
  // Sin acento claro NO se usa un neutro (negro, blanco roto): el acento que decidió el brief se queda.
  const accent = byRole('accent') ?? vivid.find((c) => c.hex !== primary)?.hex ?? null;
  return { primary, accent };
}

/**
 * La paleta del brief con el principal y el acento de la marca (HEX → HSL). El resto (fondo, texto, apagado) lo sigue decidiendo
 * la dirección y su contraste.
 * @param {{ var: string, hsl: string }[]} palette
 * @returns {{ palette: { var: string, hsl: string }[], applied: { primary: string | null, accent: string | null } }}
 */
export function applyBrandColors(palette, sheet) {
  const { primary, accent } = pickBrandColors(sheet);
  const set = { '--brand-primary': primary, '--brand-accent': accent };
  const next = palette.map((c) => (set[c.var] ? { ...c, hsl: hexToHsl(set[c.var]) } : c));
  return { palette: next, applied: { primary, accent } };
}

// ------------------------------------------------------------------ tipografías

/**
 * Letras gratis que Wyrd sabe servir (Google Fonts) y los pesos que existen de cada una. Arrancan las que NEBU ya usó en sus
 * sitios; crece con revisión de una persona, nunca sola.
 */
export const BRAND_FONTS = Object.freeze({
  'Montserrat': [400, 500, 600, 700, 800, 900],
  'Nunito Sans': [300, 400, 600, 700, 800, 900],
  'Lato': [300, 400, 700, 900],
  'Caveat': [400, 500, 600, 700],
  'Playfair Display': [400, 500, 600, 700, 800, 900],
  'Source Sans 3': [300, 400, 600, 700, 900],
  'Rubik': [300, 400, 500, 600, 700, 800, 900],
  'Outfit': [300, 400, 500, 600, 700, 800, 900],
  'Space Grotesk': [300, 400, 500, 600, 700],
  'Archivo': [300, 400, 500, 600, 700, 800, 900],
  'Big Shoulders Display': [300, 400, 500, 600, 700, 800, 900],
  'Anton': [400],
  'Bebas Neue': [400],
  'Cormorant Garamond': [300, 400, 500, 600, 700],
});

/** Letras de paga → la gratis parecida. Sólo las que NEBU ya eligió (Priority). Las claves van sin acentos ni mayúsculas. */
export const FONT_EQUIVALENTS = Object.freeze({
  'gotham': 'Montserrat',
  'avenir next': 'Nunito Sans',
  'avenir': 'Nunito Sans',
  'proxima nova': 'Montserrat',
  'helvetica neue': 'Archivo',
  'helvetica': 'Archivo',
  'futura': 'Outfit',
});

const WEIGHT_WORDS = [
  [/\b(?:black|heavy|ultra)\b/, 900], [/\b(?:extra ?bold|x ?bold)\b/, 800], [/\bsemi ?bold|\bdemi\b/, 600],
  [/\bbold\b/, 700], [/\bmedium\b/, 500], [/\blight\b/, 300],
];

const nearest = (weights, wanted) => weights.reduce((best, w) => (Math.abs(w - wanted) < Math.abs(best - wanted) ? w : best), weights[0]);

/**
 * Las letras de la ficha → lo que Wyrd puede servir.
 * @param {{ name: string, role: 'heading'|'body', weight: number|null }[]} fonts
 * @returns {{ override: { heading?: { family: string, weight: number }, body?: { family: string, weight: number } } | null,
 *   substitutions: { from: string, to: string }[], unknown: string[] }}
 */
export function resolveBrandFonts(fonts) {
  const override = {};
  const substitutions = [];
  const unknown = [];
  for (const f of fonts ?? []) {
    const key = fold(f.name);
    const free = Object.keys(BRAND_FONTS).find((family) => key === fold(family) || key.startsWith(`${fold(family)} `));
    const equivalent = Object.entries(FONT_EQUIVALENTS).find(([paid]) => key === paid || key.startsWith(`${paid} `))?.[1];
    const family = free ?? equivalent;
    if (!family) { unknown.push(f.name); continue; }
    const fromName = WEIGHT_WORDS.find(([re]) => re.test(key))?.[1];
    const wanted = f.weight ?? fromName ?? (f.role === 'heading' ? 700 : 400);
    override[f.role] = { family, weight: nearest(BRAND_FONTS[family], wanted) };
    if (!free) substitutions.push({ from: f.name, to: family });
  }
  return { override: override.heading || override.body ? override : null, substitutions, unknown };
}

const titleCase = (s) => String(s).toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());

/**
 * A7: las letras de paga que el material nombra y la gratis que Wyrd usa en su lugar, para decírselo al dueño en «Tu Prompt».
 * Es la misma tabla (FONT_EQUIVALENTS) y los mismos pesos que resolveBrandFonts: lo que se ve ahí es lo que se aplica.
 * @returns {{ from: string, paid: string, to: string, weight: number | null }[]}
 */
export function fontSubstitutions(text) {
  const names = Object.keys(FONT_EQUIVALENTS).sort((a, b) => b.length - a.length).map((n) => n.replace(/ /g, '\\s+'));
  const re = new RegExp(`(?<!\\p{L})(${names.join('|')})(?:\\s+(black|heavy|ultra|extra\\s?bold|semi\\s?bold|demi|bold|medium|light|regular))?(?!\\p{L})`, 'giu');
  const out = [];
  for (const m of String(text ?? '').matchAll(re)) {
    const paid = fold(m[1]).replace(/\s+/g, ' ');
    const to = FONT_EQUIVALENTS[paid];
    if (!to) continue;
    const from = titleCase(m[2] ? `${m[1]} ${m[2]}` : m[1]).replace(/\s+/g, ' ');
    const wanted = m[2] ? WEIGHT_WORDS.find(([w]) => w.test(fold(m[2])))?.[1] : null;
    const entry = { from, paid: titleCase(paid), to, weight: wanted ? nearest(BRAND_FONTS[to], wanted) : null };
    // Una sola línea por familia: la que trae peso gana sobre la que no.
    const at = out.findIndex((x) => x.paid === entry.paid);
    if (at === -1) out.push(entry);
    else if (out[at].weight === null && entry.weight !== null) out[at] = entry;
  }
  return out;
}

const part = (o) => (o ? `${o.family} ${o.weight}` : '-');

/** La línea de «User overrides» de DESIGN.md: la fuente de verdad de las letras de la marca (el tema se regenera desde ella). */
export function fontOverrideLine(override) {
  return override ? `- fonts: ${part(override.heading)} / ${part(override.body)}` : '';
}

/** Lo inverso: la línea → { heading?, body? }. Sólo letras que Wyrd conoce y pesos que existen. */
export function parseFontOverride(line) {
  const m = /^\s*-\s*fonts:\s*(.+?)\s*\/\s*(.+?)\s*$/im.exec(String(line ?? ''));
  if (!m) return null;
  const one = (s) => {
    const x = /^(.+?)\s+(\d{3})$/.exec(s.trim());
    if (!x || !BRAND_FONTS[x[1]] || !BRAND_FONTS[x[1]].includes(Number(x[2]))) return undefined;
    return { family: x[1], weight: Number(x[2]) };
  };
  const heading = one(m[1]);
  const body = one(m[2]);
  return heading || body ? { ...(heading ? { heading } : {}), ...(body ? { body } : {}) } : null;
}

// ------------------------------------------------------------------ DESIGN.md y avisos

/** La sección «Brand sheet» de DESIGN.md (la leen todos los carriles). '' si no hay ficha. */
export function brandSheetMarkdown(sheet, fontNotes = { substitutions: [], unknown: [] }) {
  if (!sheet) return '';
  const rows = [];
  if (sheet.colors.length > 0) rows.push(`- **Brand colors (from the client's material):** ${sheet.colors.map((c) => `${c.hex.toUpperCase()}${c.name ? ` ${c.name}` : ''} (${c.role})`).join(', ')}`);
  if (sheet.fonts.length > 0) rows.push(`- **Brand fonts (from the client's material):** ${sheet.fonts.map((f) => `${f.name} (${f.role})`).join(', ')}`);
  for (const s of fontNotes.substitutions) rows.push(`- Font used instead of ${s.from} (paid): ${s.to}. Tell the owner they can upload the web license.`);
  for (const u of fontNotes.unknown) rows.push(`- No free equivalent known for ${u}: the font of the art direction stays.`);
  if (sheet.claim) rows.push(`- **Claim:** ${sheet.claim} (use it as written: header and page title)`);
  if (sheet.audience) rows.push(`- **Audience:** ${sheet.audience}`);
  if (sheet.sections.length > 0) rows.push(`- **Sections the client asked for:** ${sheet.sections.join('; ')}`);
  if (sheet.form_fields.length > 0) rows.push(`- **Form fields the client asked for:** ${sheet.form_fields.join(', ')}`);
  if (sheet.logo_rules) rows.push(`- **Logo rules:** ${sheet.logo_rules}`);
  if (sheet.avoid.length > 0) rows.push(`- **Avoid (the client forbids it):** ${sheet.avoid.join('; ')}`);
  return rows.length === 0 ? '' : ['## Brand sheet', '', "From the client's own files. It wins over the catalog: do not contradict it.", '', ...rows, ''].join('\n');
}
