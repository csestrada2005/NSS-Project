import { platformService } from './PlatformService';
import { SupabaseService } from './SupabaseService';
import { callWithRetry, CircuitBreaker, healthProbes, takeChaosHeader } from './forgeRetry';
import { DIRECTIONS, CURRENT_VERSION } from './design/directions.js';
import { currentDirection, directionFontHrefs, buildThemeFile, cleanIndexCss, THEME_FILE } from '../utils/directionTheme.js';
import { buildDirectionOptions, type DirectionOption } from '../utils/directionProposal.js';
import { detectLanguage, notFoundPage } from '../utils/notFoundPage.js';
import { clientPhotosBlock, type ClientUpload } from '../utils/clientPhotos.js';
import { productFactsLine, PRODUCT_FEATURES, featuresStatedIn } from '../utils/productFacts.js';
import { fitsPhotoMood } from '../utils/objectPlan.js';

/**
 * DesignBriefService — per-project design brief.
 *
 * Root cause this fixes: nothing gave the generation lanes a shared brand/design
 * context, so projects came out visually incoherent (shadcn defaults, mismatched
 * palettes, emoji decorations, same structure every time). On new-project
 * scaffold we ask the model for ONE small JSON brief and persist it as three
 * project files:
 *   - DESIGN.md            — the human-readable brief (mandatory context for lanes)
 *   - src/index.css        — 5 --brand-* CSS vars injected under :root
 *   - index.html           — Google Fonts <link> for the chosen heading/body fonts
 *
 * Everything here is best-effort: if the model call fails or the JSON does not
 * parse, scaffold() returns null and project creation continues WITHOUT a brief
 * (today's behavior). The brief must never block creating a project.
 */

export interface BrandColor {
  var: string;
  hsl: string;
}

/** One row of business hours. `hours` is ALWAYS an array of these. */
export interface SiteHours {
  days: string;  // e.g. "Mon–Fri" or "Saturday"
  open: string;  // e.g. "9:00"
  close: string; // e.g. "18:00"
}

/**
 * Single source of truth for the site's contact/business facts. Produced by the
 * brief so no component invents its own (which used to yield a Santiago address
 * in Contact and a Madrid address in Footer for the same project).
 *
 * The SHAPE here is deterministic (code, not the brief). The brief only supplies
 * values; anything that does not match this shape is rejected in validate() so a
 * consumer never receives, say, `hours` as a string and crashes on `.map()`.
 */
export interface SiteFacts {
  address: { street: string; city: string; country: string }; // coherent with each other and the domain
  phone: string;         // formatted for the chosen country
  email: string;         // domain derived from the brand name
  hours: SiteHours[];    // ALWAYS a non-empty array of {days, open, close}
}

/**
 * The exact, fixed shape written into src/data/site.ts. Matches the template in
 * renderSiteTs one-to-one so every produced site.ts compiles against it.
 */
export interface SiteInfoShape {
  name: string;
  tagline: string;
  address: { street: string; city: string; country: string };
  phone: string;
  email: string;
  hours: SiteHours[];
}

export interface DesignBrief {
  brand_name: string;
  tagline: string;
  tone: string;
  design_direction: string;
  palette: BrandColor[];
  fonts: { heading: string; body: string };
  /**
   * Direcciones de arte v1 (2026-10-14): pareja FIJA de la dirección (0 o 1),
   * versión fijada (`editorial-serif@1`) y avisos de contraste del color de marca.
   */
  font_pair?: number;
  art_direction?: string;
  color_notes?: string[];
  /** 2b: los 2 bloques de dirección que propuso la IA (crudos; directionProposal los limpia). */
  directions?: unknown[];
  /** 2b: carácter que la IA dedujo del pedido; decide qué direcciones encajan. */
  energy?: 'calm' | 'loud';
  /** Fondo que el PEDIDO pide explícitamente ("estilo oscuro", "fondo blanco"); 'none' si no dice. */
  background?: 'light' | 'dark' | 'none';
  /** El pedido nombra colores de marca (si no, se usan los de la base de paletas). */
  colors_from_description?: boolean;
  /** Idioma del sitio (es/en), para textos que Wyrd escribe sin IA (404). */
  language?: 'es' | 'en';
  /** El producto es digital (app, web, sistema) según el pedido (ilustración de producto). */
  digital_product?: boolean;
  /** Funciones del producto que el PEDIDO nombra (notifications | scan | payments). Nunca agregadas por la IA. */
  product_features?: string[];
  imagery: string;
  /**
   * 3–4 concrete, photographable English search terms derived from the domain
   * and the imagery style. Used to build the verified image pool. Never empty:
   * validate() falls back to a single keyword derived from the prompt domain.
   */
  imagery_keywords: string[];
  facts?: SiteFacts;
}

/**
 * Onboarding de proyecto (bucket 5, ítem 2, mockup D) — hints opcionales del
 * usuario que deben ganarle a lo que el modelo hubiera elegido solo.
 * `tone` es inherentemente difuso (no hay un valor "correcto" a verificar),
 * así que sólo se pliega como instrucción en el prompt. El color SÍ tiene un
 * valor correcto — el que el usuario picó — así que se aplica de forma
 * determinista después de la llamada al modelo (applyPaletteHints), nunca
 * confiando en que el modelo lo haya respetado al pie de la letra.
 */
export interface DesignHints {
  /** Vibe del wizard: QUITADO en 2b (2026-10-14). Se ignora si llega de un estado viejo. */
  tone?: string;
  /**
   * Posicionamiento (2b, 2026-10-14), un clic cada uno y opcionales. Con el
   * pedido, la IA deduce el tono y propone 2 direcciones; el usuario confirma
   * al elegir una miniatura.
   */
  positioning?: {
    price?: 'accessible' | 'premium';
    visitor?: 'understand' | 'explore' | 'compare' | 'contact';
    hasMaterial?: boolean;
  };
  /** El usuario TOCÓ una paleta completa (no la preseleccionada): su fondo es una señal. */
  paletteExplicit?: boolean;
  /**
   * Paleta completa de 5 vars tomada tal cual de una fila real de la tabla
   * `colors` (DB principal de Wyrd) — modo "Sugerido por el prompt". Gana
   * sobre `pinnedPrimaryHsl` si ambos llegan (no debería pasar desde la UI).
   */
  pinnedPalette?: BrandColor[];
  /** Segundo color de marca del paso 3 ("¿tu marca ya tiene colores?"), 2026-10-15. */
  pinnedAccentHsl?: string;
  /**
   * Paleta de la base (tabla `colors`) para el giro: SÓLO se usa si el usuario
   * no dio colores y el pedido tampoco los nombra. Nunca se trata como elección
   * del usuario (check de Parkeame, 2026-10-15).
   */
  fallbackPalette?: BrandColor[];
  /**
   * Un solo HSL fijado a mano — modo "Rueda de color". Sólo se conoce
   * --brand-primary; el resto de la paleta lo sigue decidiendo el modelo,
   * mismo prompt de siempre más una restricción dura sobre ese único valor.
   */
  pinnedPrimaryHsl?: string;
}

/**
 * Aplica los hints de color de forma determinista sobre un brief ya
 * validado — nunca antes: no hay nada que corregir si el modelo falló, y
 * `generate()` ya devuelve null en ese caso. Pura y exportada para
 * testearla sin red (DesignBriefService.test.ts).
 */
export function applyPaletteHints(brief: DesignBrief, hints?: DesignHints): DesignBrief {
  if (!hints) return brief;
  if (hints.pinnedPalette && hints.pinnedPalette.length === REQUIRED_BRAND_VARS.length) {
    return { ...brief, palette: hints.pinnedPalette };
  }
  if (hints.pinnedPrimaryHsl || hints.pinnedAccentHsl) {
    const { pinnedPrimaryHsl: p, pinnedAccentHsl: a } = hints;
    return {
      ...brief,
      palette: brief.palette.map((c) =>
        c.var === '--brand-primary' && p ? { ...c, hsl: p } : c.var === '--brand-accent' && a ? { ...c, hsl: a } : c),
    };
  }
  // Ni el usuario ni el pedido dieron colores: los de la base de paletas para el giro.
  if (brief.colors_from_description === false && hints.fallbackPalette?.length === REQUIRED_BRAND_VARS.length) {
    const fb = new Map(hints.fallbackPalette.map((c) => [c.var, c.hsl]));
    return {
      ...brief,
      palette: brief.palette.map((c) =>
        (c.var === '--brand-primary' || c.var === '--brand-accent') && fb.get(c.var) ? { ...c, hsl: fb.get(c.var)! } : c),
    };
  }
  return brief;
}

/** One verified image from the Unsplash-backed pool (server /api/images/search). */
export interface PoolImage {
  url: string;
  description: string;
  author_name: string;
  author_link: string;
  /** Dirección de "download" de Unsplash: se avisa sólo si la foto se usa. */
  download_location?: string;
  /** Color dominante (Unsplash), para que la foto encaje con el estilo. */
  color?: string;
  /** La descripción es la palabra buscada: no describe la foto. */
  description_fallback?: boolean;
}

/** The 5 brand CSS variables the brief must define, in order. */
const REQUIRED_BRAND_VARS = [
  '--brand-bg',
  '--brand-fg',
  '--brand-primary',
  '--brand-accent',
  '--brand-muted',
] as const;

const VALID_DIRECTIONS = new Set([
  'editorial-serif',
  'bold-geometric',
  'dark-cinematic',
  'soft-organic',
  'minimal-swiss',
]);

export class DesignBriefService {
  // -------------------------------------------------------------------------
  // JSON extraction — mirrors the defensive pattern used in Architect
  // (extractJsonArray/sanitizeJson) but for a single object.
  // -------------------------------------------------------------------------

  /** Extract the outermost JSON object from a model response. */
  private static extractJsonObject(text: string): string {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) return text.slice(start, end + 1);
    return '{}';
  }

  /**
   * Replace raw control characters that break JSON.parse when they appear
   * literally inside string values. Same targeted approach as Architect.
   */
  private static sanitizeJson(raw: string): string {
    let result = '';
    let inString = false;
    let escaped = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (escaped) {
        result += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        result += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        result += ch;
        continue;
      }
      if (inString && (ch === '\n' || ch === '\r' || ch === '\t')) {
        result += ' ';
        continue;
      }
      result += ch;
    }
    return result;
  }

  /** Validate and normalize a parsed object into a DesignBrief, or null. */
  private static validate(obj: unknown): DesignBrief | null {
    if (!obj || typeof obj !== 'object') return null;
    const o = obj as Record<string, unknown>;

    const str = (v: unknown): string | null =>
      typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;

    const brand_name = str(o.brand_name);
    const tagline = str(o.tagline);
    const tone = str(o.tone);
    const imagery = str(o.imagery);
    // 2b: la dirección principal es la primera de `directions` (o el campo viejo).
    const directions = Array.isArray(o.directions) ? o.directions : [];
    const firstDir = directions[0] as Record<string, unknown> | undefined;
    let design_direction = str(firstDir?.id) ?? str(o.design_direction);

    if (!brand_name || !tagline || !tone || !imagery || !design_direction) return null;
    if (!VALID_DIRECTIONS.has(design_direction)) {
      // Keep the pipeline resilient to a slightly off value — fall back to a
      // safe default rather than discarding the whole brief.
      design_direction = 'minimal-swiss';
    }

    // Direcciones de arte v1 (2026-10-14): parejas FIJAS por dirección; la IA
    // sólo elige 0 o 1. Las fuentes que invente se ignoran.
    const rawPair = firstDir?.font_pair ?? o.font_pair;
    const font_pair = rawPair === 1 || rawPair === '1' ? 1 : 0;
    const pair = DIRECTIONS[design_direction].versions[CURRENT_VERSION].fonts[font_pair];
    const heading = pair.heading.family;
    const body = pair.body.family;
    const art_direction = `${design_direction}@${CURRENT_VERSION}`;

    // Palette: exactly the 5 required vars. Accept any order, remap to the
    // canonical order, and require an hsl string for each.
    if (!Array.isArray(o.palette)) return null;
    const byVar = new Map<string, string>();
    for (const entry of o.palette) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const v = str(e.var);
      const hsl = str(e.hsl);
      if (v && hsl) byVar.set(v, hsl);
    }
    const palette: BrandColor[] = [];
    for (const v of REQUIRED_BRAND_VARS) {
      const hsl = byVar.get(v);
      if (!hsl) return null;
      palette.push({ var: v, hsl });
    }

    // Facts are best-effort: a valid brief without a usable facts block still
    // scaffolds (site.ts falls back to a placeholder). Only attach facts when
    // the WHOLE shape validates — address as {street,city,country}, and hours as
    // a non-empty array of {days,open,close}. A partial/mistyped facts block is
    // discarded so site.ts never gets written with a shape a consumer can't use.
    let facts: SiteFacts | undefined;
    const factsRaw = o.facts as Record<string, unknown> | undefined;
    if (factsRaw && typeof factsRaw === 'object') {
      const addrRaw = factsRaw.address as Record<string, unknown> | undefined;
      const street = addrRaw && typeof addrRaw === 'object' ? str(addrRaw.street) : null;
      const city = addrRaw && typeof addrRaw === 'object' ? str(addrRaw.city) : null;
      const country = addrRaw && typeof addrRaw === 'object' ? str(addrRaw.country) : null;

      const phone = str(factsRaw.phone);
      const email = str(factsRaw.email);

      const hours: SiteHours[] = [];
      if (Array.isArray(factsRaw.hours)) {
        for (const entry of factsRaw.hours) {
          if (!entry || typeof entry !== 'object') continue;
          const e = entry as Record<string, unknown>;
          const days = str(e.days);
          const open = str(e.open);
          const close = str(e.close);
          if (days && open && close) hours.push({ days, open, close });
        }
      }

      if (street && city && country && phone && email && hours.length > 0) {
        facts = { address: { street, city, country }, phone, email, hours };
      }
    }

    // imagery_keywords: same shape discipline as the rest of the brief
    // (Array.isArray + non-empty strings). A missing/invalid field is not fatal
    // — it is left empty here and generate() derives a fallback from the prompt.
    const imagery_keywords: string[] = [];
    if (Array.isArray(o.imagery_keywords)) {
      for (const kw of o.imagery_keywords) {
        const s = str(kw);
        if (s) imagery_keywords.push(s);
      }
    }

    return {
      brand_name,
      tagline,
      tone,
      design_direction,
      palette,
      fonts: { heading, body },
      font_pair,
      art_direction,
      directions,
      ...(o.energy === 'calm' || o.energy === 'loud' ? { energy: o.energy } : {}),
      background: o.background === 'light' || o.background === 'dark' ? o.background : 'none',
      digital_product: o.digital_product === true,
      product_features: Array.isArray(o.product_features)
        ? [...new Set(o.product_features.filter((f): f is string => typeof f === 'string' && PRODUCT_FEATURES.includes(f)))]
        : [],
      ...(typeof o.colors_from_description === 'boolean' ? { colors_from_description: o.colors_from_description } : {}),
      imagery,
      imagery_keywords,
      facts,
    };
  }

  /**
   * Derive a single, best-effort English search keyword from the user's prompt
   * domain — the fallback when the brief omits imagery_keywords. Strips
   * punctuation and generic build/site filler, then takes the first meaningful
   * token (defaulting to "business" so the pool search always has something).
   */
  private static deriveFallbackKeyword(prompt: string): string {
    const STOP = new Set([
      'a', 'an', 'the', 'for', 'with', 'and', 'or', 'to', 'of', 'my', 'our', 'your',
      'build', 'create', 'make', 'design', 'want', 'need', 'please',
      'website', 'site', 'app', 'application', 'page', 'landing', 'web',
      'simple', 'modern', 'clean', 'nice', 'small', 'new',
    ]);
    const words = (prompt || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter((w) => w.length > 2 && !STOP.has(w));
    return words[0] || 'business';
  }

  // -------------------------------------------------------------------------
  // Brief generation
  // -------------------------------------------------------------------------

  /**
   * Ask the model for a design brief coherent with the user's prompt domain.
   * 2026-10-16: sin respaldos. La llamada pasa por forgeRetry ('api' si la IA
   * no responde); si responde pero no se puede leer, UN reintento con el
   * motivo ('unreadable' si vuelve a fallar). El llamador se detiene.
   */
  static async generate(prompt: string, hints?: DesignHints, fixedDirection?: string): Promise<BriefResult> {
    const pinnedPrimaryLine = (hints?.pinnedPrimaryHsl
      ? `\nThe --brand-primary color is ALREADY DECIDED by the user and MUST be ` +
        `exactly "${hints.pinnedPrimaryHsl}" (raw HSL channels) — build the rest ` +
        `of the palette coherently around it, but never change this one value.`
      : '') + (hints?.pinnedAccentHsl
      ? `\nThe --brand-accent color is ALREADY DECIDED by the user: exactly "${hints.pinnedAccentHsl}".`
      : '') +
      '\nColors named in the description (e.g. "neon green accent", "near-black green background") are the user\'s explicit request: the palette MUST follow them.';
    // 2b (2026-10-14): sin vibe. Posicionamiento + ejes de cada dirección.
    const pos = hints?.positioning ?? {};
    const VISITOR: Record<string, string> = {
      understand: 'understand quickly what is offered', explore: 'explore and be convinced',
      compare: 'compare and decide with data', contact: 'trust and get in touch calmly',
    };
    const positioningLine =
      (pos.price ? `\nPrice positioning (from the user): ${pos.price}.` : '') +
      (pos.visitor ? `\nWhat the visitor wants (from the user): ${VISITOR[pos.visitor] ?? pos.visitor}.` : '') +
      (pos.hasMaterial === true ? '\nThe client HAS their own photos/video.' : '') +
      (pos.hasMaterial === false ? '\nThe client has NO own photos/video: prefer directions that work with type, color and stock places.' : '');
    const fixedLine = fixedDirection
      ? `\nThe design direction is ALREADY CHOSEN by the user: "${fixedDirection}". The first entry of "directions" MUST be it.`
      : '';
    const axesLine = '\nDirections and what they suit (price · tone · visitor · density):\n' +
      Object.entries(DIRECTIONS).map(([id, d]) => {
        const v = d.versions[CURRENT_VERSION];
        return `- ${id}: ${v.axes.price} · ${v.axes.tone} · ${v.axes.visitor} · ${v.axes.density}. Fonts: 0 = ${v.fonts[0].heading.family} + ${v.fonts[0].body.family}; 1 = ${v.fonts[1].heading.family} + ${v.fonts[1].body.family}`;
      }).join('\n');

    const system =
      'You are a brand and design director. Given a short product description, ' +
      'produce a concise, opinionated design brief coherent with the product\'s ' +
      'domain. Respond with ONLY a raw JSON object (no markdown, no code fences, ' +
      `no prose) with EXACTLY this shape:${pinnedPrimaryLine}${positioningLine}${fixedLine}${axesLine}\n` +
      '{\n' +
      '  "brand_name": string,   // coherent with the domain of the user prompt\n' +
      '  "tagline": string,\n' +
      '  "tone": string,         // 1 line: how the copy should sound (deduce it from the description, price and visitor)\n' +
      '  "energy": "calm" | "loud",   // the character this business needs (calm: serene, quiet; loud: intense, forceful); both directions must suit it\n' +
      '  "background": "light" | "dark" | "none",   // ONLY what the description explicitly asks for the background ("dark style", "white background"); "none" if it says nothing\n' +
      '  "colors_from_description": boolean,   // true only if the description names brand colors\n' +
      '  "digital_product": boolean,   // true only if what the business sells/offers is an app, website or software\n' +
      '  "product_features": [],   // ONLY features the description itself names, from: "notifications", "scan" (QR/scanning), "payments" (paying in the app). Never add one the text does not say\n' +
      '  "directions": [         // EXACTLY 2 DIFFERENT art directions from the list above, best first. They must differ clearly (light vs dark, serif vs sans, square vs rounded, calm vs loud), never two quiet light ones\n' +
      '    { "id": string, "font_pair": 0 | 1, "why": string,  // why: ONE short sentence for the user, in the language of the description, about THIS business (never generic)\n' +
      '      "neutrals": { "bg": "...", "fg": "...", "muted": "..." } }  // HSL neutrals for THIS direction (dark-cinematic: dark bg)\n' +
      '  ],\n' +
      '  "palette": [            // EXACTLY 5 entries, colors in HSL (e.g. "24 90% 55%"); bg/fg/muted for the FIRST direction\n' +
      '    { "var": "--brand-bg", "hsl": "..." },\n' +
      '    { "var": "--brand-fg", "hsl": "..." },\n' +
      '    { "var": "--brand-primary", "hsl": "..." },\n' +
      '    { "var": "--brand-accent", "hsl": "..." },\n' +
      '    { "var": "--brand-muted", "hsl": "..." }\n' +
      '  ],\n' +
      '  "imagery": string,      // 1 line: photographic style for the domain\n' +
      '  "imagery_keywords": [string, string, string],  // 3-4 CONCRETE, photographable English search terms derived from the domain and imagery (e.g. bakery: ["artisan bread", "bakery interior", "pastry closeup", "baker hands dough"])\n' +
      '  "facts": {              // the site\'s real-sounding contact data — ONE coherent set\n' +
      '    "address": {          // an OBJECT with these three string fields\n' +
      '      "street": string,   // street line, e.g. "123 Market St"\n' +
      '      "city": string,     // city\n' +
      '      "country": string   // country — coherent with the city and phone code\n' +
      '    },\n' +
      '    "phone": string,      // formatted for the chosen country\n' +
      '    "email": string,      // domain derived from the brand name (e.g. hello@brandname.com)\n' +
      '    "hours": [            // an ARRAY with AT LEAST ONE object (never a string)\n' +
      '      { "days": string, "open": string, "close": string }  // e.g. { "days": "Mon–Fri", "open": "9:00", "close": "18:00" }\n' +
      '    ]\n' +
      '  }\n' +
      '}\n' +
      'The hsl values must be raw HSL channels WITHOUT the hsl() wrapper (e.g. ' +
      '"210 40% 96%"), so they can be dropped straight into CSS variables. ' +
      'Ensure --brand-fg has strong contrast against --brand-bg. The facts block ' +
      'must be internally consistent: the city and country in the address, the ' +
      'phone country code and the email domain must all belong to the same brand.';

    const userContent = `PRODUCT DESCRIPTION:\n${prompt}`;
    let note = '';
    let firstReason: string | undefined;
    for (let round = 1; round <= 2; round++) {
      const call = await callWithRetry({
        label: '[DesignBriefService] brief',
        breaker: new CircuitBreaker(
          healthProbes(async () => (await SupabaseService.getInstance().getAuthHeader()).Authorization)
        ),
        timeoutMs: 120_000,
        doCall: (attemptSignal) => platformService.callForgeChat({
          model: 'claude-sonnet-4-6',
          max_tokens: 1600,
          system,
          messages: [{ role: 'user', content: userContent + note }],
        }, attemptSignal, takeChaosHeader()),
      });
      if ('finalError' in call) {
        console.warn(`[DesignBriefService] la IA no respondió al brief (${call.finalError}): se detiene`);
        return { brief: null, failure: { kind: 'api', reason: call.finalError } };
      }
      const read = this.readBrief(call.data, prompt, hints);
      if (read.brief) return { brief: read.brief, recoveredFrom: firstReason };
      firstReason ??= read.reason;
      console.warn(`[DesignBriefService] brief ilegible (${read.reason})${round === 1 ? ' → un reintento' : ': se detiene'}`);
      note =
        `\n\nYOUR PREVIOUS RESPONSE COULD NOT BE USED (${read.reason}). Respond ONLY with the raw JSON ` +
        'object of the exact shape described: no prose, no code fences, no trailing commas, every string closed.';
    }
    return { brief: null, failure: { kind: 'unreadable', reason: firstReason ?? 'brief ilegible' } };
  }

  /** Lee y valida la respuesta del brief: el brief listo, o el motivo por el que no sirve. */
  private static readBrief(
    data: any,
    prompt: string,
    hints?: DesignHints,
  ): { brief: DesignBrief; reason?: undefined } | { brief: null; reason: string } {
    try {
      const text: string = data?.content?.[0]?.text ?? '';
      if (!text) return { brief: null, reason: 'respuesta vacía' };

      const parsed = JSON.parse(this.sanitizeJson(this.extractJsonObject(text)));
      let brief = this.validate(parsed);
      if (!brief) return { brief: null, reason: 'el JSON no tiene la forma del brief' };
      brief = applyPaletteHints(brief, hints);
      // Candado (2026-10-15): una función del producto sólo queda si el texto del
      // pedido la respalda; la IA del brief no puede agregar funciones.
      brief.product_features = featuresStatedIn(prompt, brief.product_features);
      // Fallback: guarantee at least one search keyword for the image pool.
      if (brief.imagery_keywords.length === 0) {
        brief.imagery_keywords = [this.deriveFallbackKeyword(prompt)];
        console.warn('[DesignBriefService] imagery_keywords missing, derived fallback:', brief.imagery_keywords);
      }
      return { brief };
    } catch (e) {
      return { brief: null, reason: e instanceof Error ? e.message.slice(0, 120) : 'JSON ilegible' };
    }
  }

  // -------------------------------------------------------------------------
  // File producers (pure functions — easy to reason about and test)
  // -------------------------------------------------------------------------

  /** Human-readable DESIGN.md contents for the given brief. */
  static toMarkdown(brief: DesignBrief): string {
    const paletteRows = brief.palette
      .map(c => `| \`${c.var}\` | \`${c.hsl}\` |`)
      .join('\n');

    return [
      `# Design Brief`,
      ``,
      `> This file is the mandatory design source of truth for this project.`,
      `> Every generated component must follow it: palette, fonts, tone and imagery.`,
      ``,
      `## Brand`,
      ``,
      `- **Name:** ${brief.brand_name}`,
      `- **Tagline:** ${brief.tagline}`,
      `- **Tone of copy:** ${brief.tone}`,
      `- **Design direction:** ${brief.design_direction}`,
      ...(brief.art_direction ? [`- **Art direction:** ${brief.art_direction}`] : []),
      ...(brief.art_direction ? [productFactsLine({ digital: !!brief.digital_product, features: brief.product_features })] : []),
      ``,
      `## Palette`,
      ``,
      brief.art_direction
        ? `This table is the ONLY source of the brand colors: \`src/theme.css\` is generated from it. To change a color, edit this table (never index.css, never theme.css).`
        : `All colors MUST be referenced through these CSS variables (defined in \`src/index.css\`).`,
      `Never hardcode hex/HSL values in components.`,
      ``,
      `| Variable | HSL |`,
      `| --- | --- |`,
      paletteRows,
      ``,
      `## Typography`,
      ``,
      `- **Headings:** ${brief.fonts.heading}`,
      `- **Body:** ${brief.fonts.body}`,
      ...(brief.art_direction
        ? [`- **Labels (mono):** ${directionFontHrefs(this.fontPairOf(brief)).monoFamily}`,
          `- Fixed pair of the art direction: never add another font.`]
        : []),
      ``,
      ...(brief.color_notes && brief.color_notes.length > 0
        ? [`## Color notes`, ``, ...brief.color_notes.map((n) => `- ${n}`), ``]
        : []),
      ...(brief.art_direction
        ? [`## User overrides`, ``,
          `Changes the user explicitly asked for. They win over the art direction; never "correct" them back.`, ``,
          `- (none yet)`, ``]
        : []),
      `## Imagery`,
      ``,
      `${brief.imagery}`,
      `Use real photography from images.unsplash.com relevant to the domain. Never use`,
      `emoji placeholders or plain colored divs. Every image needs a descriptive alt`,
      `attribute and an aspect-ratio class.`,
      ``,
    ].join('\n');
  }

  /**
   * Append the verified image pool to DESIGN.md. Each row is one real Unsplash
   * photo; the model must pick BY DESCRIPTION (never invent URLs). Attribution
   * lives in its own Credit column as a markdown link to the photographer's
   * profile (name only when no author_link is available). Returns the markdown
   * unchanged when the pool is empty (caller then keeps today's no-pool fallback
   * behavior).
   */
  static appendImagePool(markdown: string, images: PoolImage[]): string {
    if (!Array.isArray(images) || images.length === 0) return markdown;

    const cell = (s: string) => (s || '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
    const credit = (img: PoolImage) => {
      const name = cell(img.author_name);
      return name ? (img.author_link ? `[${name}](${cell(img.author_link)})` : name) : '';
    };

    // The first image is, by construction, the first result of the first
    // keyword — the most representative photo for the business — so it is
    // reserved exclusively for the hero section. A pool of exactly one image
    // is the one exception: reserving it would leave the rest of the site
    // without any photos at all, so with a single image nothing is reserved.
    const reserveHero = images.length > 1;

    const rows = images
      .map((img, i) => {
        const base = `| ${cell(img.url)} | ${cell(img.description)} | ${credit(img)} |`;
        return reserveHero ? `${base} ${i === 0 ? 'HERO (exclusive)' : ''} |` : base;
      })
      .join('\n');

    const header = reserveHero
      ? '| URL | Description | Credit | Role |'
      : '| URL | Description | Credit |';
    const separator = reserveHero ? '| --- | --- | --- | --- |' : '| --- | --- | --- |';

    const intro = reserveHero
      ? [
          'Use ONLY these images. Choose by description. Keep URL params as given.',
          '',
          'Row 1 is marked HERO in the Role column: that image is reserved exclusively for the hero section and must NOT be reused in any other section.',
        ]
      : ['Use ONLY these images. Choose by description. Keep URL params as given.'];

    return [
      markdown.trimEnd(),
      '',
      '## Approved Image Pool',
      '',
      ...intro,
      '',
      header,
      separator,
      rows,
      '',
    ].join('\n');
  }

  /**
   * Inject the 5 --brand-* CSS variables under the first `:root {` block.
   * If no :root block exists, prepend a fresh one. Idempotent: existing
   * --brand-* declarations are removed before re-injecting.
   */
  static injectCssVars(css: string, brief: DesignBrief): string {
    const declarations = brief.palette
      .map(c => `    ${c.var}: ${c.hsl};`)
      .join('\n');
    const block = `\n    /* Brand palette (design brief) */\n${declarations}\n`;

    // Drop any prior brand declarations so re-running stays idempotent.
    let base = css.replace(/[ \t]*--brand-[\w-]+:[^;\n]*;[ \t]*\n?/g, '');
    base = base.replace(/[ \t]*\/\* Brand palette \(design brief\) \*\/[ \t]*\n?/g, '');

    const rootIdx = base.indexOf(':root {');
    if (rootIdx !== -1) {
      const insertAt = rootIdx + ':root {'.length;
      return base.slice(0, insertAt) + block + base.slice(insertAt);
    }

    // No :root — prepend one. Keep any leading @import/@tailwind lines on top.
    return `:root {${block}}\n\n${base}`;
  }

  /** Pareja fija de la dirección de arte del brief. */
  static fontPairOf(brief: DesignBrief) {
    return currentDirection(brief.design_direction).spec.fonts[brief.font_pair === 1 ? 1 : 0];
  }

  /** Build a Google Fonts stylesheet URL for the heading + body families. */
  static buildFontHref(brief: DesignBrief): string {
    // Direcciones v1: sólo los pesos de la pareja fija (≤3), con su ancho si lo trae.
    if (brief.art_direction) return directionFontHrefs(this.fontPairOf(brief)).main;
    const fam = (name: string) =>
      `family=${encodeURIComponent(name.trim()).replace(/%20/g, '+')}:wght@400;500;600;700`;
    const families = [brief.fonts.heading, brief.fonts.body]
      .filter((v, i, arr) => arr.indexOf(v) === i) // dedupe if heading === body
      .map(fam)
      .join('&');
    return `https://fonts.googleapis.com/css2?${families}&display=swap`;
  }

  /**
   * Inject the Google Fonts <link> (with preconnect) into <head>. Idempotent:
   * a previously injected brief-fonts link is replaced.
   */
  static injectFontLink(html: string, brief: DesignBrief): string {
    const href = this.buildFontHref(brief);
    const marker = 'data-brief-fonts';
    const links =
      `    <link rel="preconnect" href="https://fonts.googleapis.com" ${marker} />\n` +
      `    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin ${marker} />\n` +
      `    <link rel="stylesheet" ${marker} href="${href}" />\n` +
      // Mono de etiquetas: un peso y sólo sus caracteres (`text=`), pesa casi nada.
      (brief.art_direction
        ? `    <link rel="stylesheet" ${marker} href="${directionFontHrefs(this.fontPairOf(brief)).mono}" />\n`
        : '');

    // Remove any prior brief-fonts links so re-running stays idempotent.
    const stripped = html.replace(
      new RegExp(`[ \\t]*<link[^>]*${marker}[^>]*>\\s*\\n?`, 'g'),
      ''
    );

    if (stripped.includes('</head>')) {
      return stripped.replace('</head>', `${links}  </head>`);
    }
    // No </head> — best effort: prepend the links.
    return links + stripped;
  }

  // -------------------------------------------------------------------------
  // SEO scaffold (P0-3) — title, meta description, Open Graph / Twitter cards,
  // robots.txt and a brand favicon. Generated projects used to ship with the
  // template's "Vite + React" title and no metadata; this gives every new
  // project sane, brand-derived SEO from the first scaffold. Idempotent via the
  // SEO_MARKER attribute so re-running never duplicates tags.
  // -------------------------------------------------------------------------

  static readonly SEO_MARKER = 'data-brief-seo';

  /** Neutral SEO fallbacks used when no brief could be produced. */
  static readonly SEO_FALLBACK = {
    title: 'Your App',
    description: 'A modern website built with Wyrd.',
    brandInitial: 'W',
    primaryHsl: '222 47% 40%',
  };

  private static escapeHtmlAttr(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** `<title>` text: "{brand} — {tagline}". */
  static buildSeoTitle(brandName: string, tagline: string): string {
    return `${brandName} — ${tagline}`;
  }

  /**
   * A ~150-char meta description derived from the tagline (and tone as a second
   * sentence when it fits). Collapses whitespace and truncates on a word
   * boundary with an ellipsis so it never exceeds ~155 chars.
   */
  static buildMetaDescription(tagline: string, tone: string): string {
    const raw = tone ? `${tagline}. ${tone}` : tagline;
    const collapsed = raw.replace(/\s+/g, ' ').trim();
    const LIMIT = 155;
    if (collapsed.length <= LIMIT) return collapsed;
    const cut = collapsed.slice(0, LIMIT);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…';
  }

  /**
   * Inject title + meta description + Open Graph + Twitter card + favicon link
   * into <head>. Replaces the template's <title> and strips any previously
   * injected SEO tags (SEO_MARKER) so the operation is idempotent.
   */
  static injectSeo(html: string, opts: { title: string; description: string }): string {
    const marker = this.SEO_MARKER;
    const t = this.escapeHtmlAttr(opts.title);
    const d = this.escapeHtmlAttr(opts.description);

    // Drop any prior SEO-marked tags so re-running does not duplicate them.
    let out = html.replace(
      new RegExp(`[ \\t]*<(?:meta|link)[^>]*${marker}[^>]*>\\s*\\n?`, 'g'),
      ''
    );

    // Title: replace the existing one, or add one before </head>.
    if (/<title>[\s\S]*?<\/title>/.test(out)) {
      out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${t}</title>`);
    } else if (out.includes('</head>')) {
      out = out.replace('</head>', `    <title>${t}</title>\n  </head>`);
    }

    const tags =
      `    <meta name="description" content="${d}" ${marker} />\n` +
      `    <meta property="og:title" content="${t}" ${marker} />\n` +
      `    <meta property="og:description" content="${d}" ${marker} />\n` +
      `    <meta property="og:type" content="website" ${marker} />\n` +
      `    <meta name="twitter:card" content="summary_large_image" ${marker} />\n` +
      `    <link rel="icon" type="image/svg+xml" href="/favicon.svg" ${marker} />\n`;

    if (out.includes('</head>')) {
      return out.replace('</head>', `${tags}  </head>`);
    }
    return tags + out;
  }

  /** Standard permissive robots.txt for public sites. */
  static robotsTxt(): string {
    return ['User-agent: *', 'Allow: /', ''].join('\n');
  }

  /**
   * Pick a readable text color (near-black or white) for a letter drawn over the
   * given HSL background, based on its lightness channel (the last `%` value).
   */
  private static faviconTextColor(hsl: string): string {
    const matches = hsl.match(/(\d+(?:\.\d+)?)%/g);
    const lightness = matches && matches.length > 0
      ? parseFloat(matches[matches.length - 1])
      : 50;
    return lightness > 60 ? '#111827' : '#ffffff';
  }

  /**
   * A self-contained SVG favicon: the brand's initial centered on a rounded
   * square filled with --brand-primary. The HSL channels are inlined (a favicon
   * is a standalone document and cannot read index.css variables). Valid SVG —
   * never a broken placeholder.
   */
  static buildFaviconSvg(brandInitial: string, primaryHsl: string): string {
    const letter = this.escapeHtmlAttr((brandInitial || 'W').trim().charAt(0).toUpperCase() || 'W');
    const text = this.faviconTextColor(primaryHsl);
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">`,
      `  <rect width="64" height="64" rx="12" fill="hsl(${primaryHsl})" />`,
      `  <text x="32" y="32" dy="0.35em" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="38" font-weight="700" fill="${text}">${letter}</text>`,
      `</svg>`,
      '',
    ].join('\n');
  }

  // -------------------------------------------------------------------------
  // Base wiring — body + headings. Kept between sentinel comments so both the
  // scaffold and the brief guard (AIOrchestrator) can locate, strip and rewrite
  // exactly this block without touching the rest of index.css.
  // -------------------------------------------------------------------------

  static readonly BASE_START = '/* design-brief:base:start */';
  static readonly BASE_END = '/* design-brief:base:end */';

  /** Fresh regex matching the sentinel-wrapped base block (no shared lastIndex). */
  static baseBlockRegex(): RegExp {
    return /\/\* design-brief:base:start \*\/[\s\S]*?\/\* design-brief:base:end \*\/\n?/g;
  }

  private static fontStack(name: string): string {
    return `'${name}', ui-sans-serif, system-ui, sans-serif`;
  }

  /**
   * The brief's base wiring: body background/foreground/font and heading font.
   * Same output used at scaffold time and when the guard restores a dropped
   * block, so the two never drift.
   */
  static buildBaseCss(headingFont: string, bodyFont: string): string {
    return [
      this.BASE_START,
      '@layer base {',
      '  body {',
      '    background-color: hsl(var(--brand-bg));',
      '    color: hsl(var(--brand-fg));',
      `    font-family: ${this.fontStack(bodyFont)};`,
      '  }',
      '  h1, h2, h3, h4, h5, h6 {',
      `    font-family: ${this.fontStack(headingFont)};`,
      '  }',
      '}',
      this.BASE_END,
    ].join('\n');
  }

  /** Append (idempotently) the brief's base wiring to the end of index.css. */
  static injectBaseCss(css: string, brief: DesignBrief): string {
    const stripped = css.replace(this.baseBlockRegex(), '').trimEnd();
    return `${stripped}\n\n${this.buildBaseCss(brief.fonts.heading, brief.fonts.body)}\n`;
  }

  // -------------------------------------------------------------------------
  // Single-source site data — src/data/site.ts
  // -------------------------------------------------------------------------

  private static tsLiteral(value: string): string {
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  }

  /**
   * The deterministic fallback values for site.ts. Every field is already the
   * exact shape the fixed template expects, so rendering these ALWAYS compiles.
   */
  private static readonly SITE_FALLBACK: SiteInfoShape = {
    name: 'Your Company',
    tagline: 'Your tagline goes here',
    address: {
      street: 'Set your address in src/data/site.ts',
      city: 'Your City',
      country: 'Your Country',
    },
    phone: '+1 (555) 000-0000',
    email: 'hello@example.com',
    hours: [{ days: 'Mon–Fri', open: '9:00', close: '18:00' }],
  };

  /**
   * Coerce a brief into the fixed site.ts shape, applying the fallback field by
   * field so the result NEVER violates the template. `validate()` already
   * guarantees `brief.facts` (when present) matches the shape via typeof checks
   * and Array.isArray, but we re-guard here so toSiteTs can never emit a site.ts
   * that fails to compile — the schema is code, not the brief.
   */
  private static coerceSiteInfo(brief: DesignBrief): SiteInfoShape {
    const fb = this.SITE_FALLBACK;
    const f = brief.facts;
    const validHours =
      f && Array.isArray(f.hours) && f.hours.length > 0 &&
      f.hours.every(
        h => h && typeof h.days === 'string' && typeof h.open === 'string' && typeof h.close === 'string'
      );
    const validAddress =
      f && f.address && typeof f.address === 'object' &&
      typeof f.address.street === 'string' &&
      typeof f.address.city === 'string' &&
      typeof f.address.country === 'string';

    return {
      name: typeof brief.brand_name === 'string' && brief.brand_name ? brief.brand_name : fb.name,
      tagline: typeof brief.tagline === 'string' && brief.tagline ? brief.tagline : fb.tagline,
      address: validAddress ? f!.address : fb.address,
      phone: f && typeof f.phone === 'string' && f.phone ? f.phone : fb.phone,
      email: f && typeof f.email === 'string' && f.email ? f.email : fb.email,
      hours: validHours ? f!.hours : fb.hours,
    };
  }

  /** src/data/site.ts built from the brief (facts + brand identity). */
  static toSiteTs(brief: DesignBrief): string {
    return this.renderSiteTs(this.coerceSiteInfo(brief));
  }

  /**
   * Minimal placeholder site.ts for when no brief could be produced. Keeps the
   * single-source contract intact so components always have siteInfo to import.
   */
  static placeholderSiteTs(): string {
    return this.renderSiteTs(this.SITE_FALLBACK);
  }

  /**
   * Render the FIXED site.ts template. The schema (field names, address object,
   * hours array) is hardcoded here — the brief only fills in the string values —
   * so a consumer can rely on `siteInfo.hours.map(...)` never crashing.
   */
  private static renderSiteTs(info: SiteInfoShape): string {
    const hoursRows = info.hours
      .map(
        h =>
          `  { days: ${this.tsLiteral(h.days)}, open: ${this.tsLiteral(h.open)}, close: ${this.tsLiteral(h.close)} },`
      )
      .join('\n');

    return [
      '// Single source of truth for the site\'s contact and brand data.',
      '// Every component MUST import contact/brand facts from here — never inline them.',
      '// SHAPE IS FIXED: address is an object, hours is an array of {days, open, close}.',
      'export const siteInfo = {',
      `  name: ${this.tsLiteral(info.name)},`,
      `  tagline: ${this.tsLiteral(info.tagline)},`,
      '  address: {',
      `    street: ${this.tsLiteral(info.address.street)},`,
      `    city: ${this.tsLiteral(info.address.city)},`,
      `    country: ${this.tsLiteral(info.address.country)},`,
      '  },',
      `  phone: ${this.tsLiteral(info.phone)},`,
      `  email: ${this.tsLiteral(info.email)},`,
      '  hours: [',
      hoursRows,
      '  ],',
      '} as const;',
      '',
      'export type SiteInfo = typeof siteInfo;',
      '',
    ].join('\n');
  }

  // -------------------------------------------------------------------------
  // Scaffold orchestration
  // -------------------------------------------------------------------------

  /**
   * Generate the brief and return the set of project files to write for it:
   * DESIGN.md, the updated src/index.css and the updated index.html. Returns
   * null when no brief could be produced (caller keeps today's behavior).
   *
   * `files` is the freshly-loaded template map — used as the base content for
   * the CSS/HTML injections.
   */
  /**
   * Grupo de fotos buscado en el último scaffold (2026-10-08): al terminar la
   * primera generación se avisa a Unsplash sólo por las que el sitio usa.
   */
  private static lastImagePool: PoolImage[] = [];

  /** Fotos de objetos (2026-10-15): entran al mismo aviso a Unsplash si el sitio las usa. */
  static addToImagePool(images: PoolImage[]): void {
    const known = new Set(this.lastImagePool.map((p) => p.url));
    this.lastImagePool = [...this.lastImagePool, ...images.filter((p) => !known.has(p.url))];
  }

  /** Devuelve el grupo del último scaffold y lo olvida (un aviso por proyecto). */
  static takeImagePool(): PoolImage[] {
    const pool = this.lastImagePool;
    this.lastImagePool = [];
    return pool;
  }

  // -------------------------------------------------------------------------
  // 2b (2026-10-14): proponer → el usuario elige → armar con lo elegido.
  // -------------------------------------------------------------------------

  /**
   * Una sola llamada al brief: parte neutral + 2 bloques de dirección, y las
   * 5 opciones ya con su paleta final (la miniatura y el sitio usan la misma).
   * Las fotos se buscan aquí porque no dependen de la dirección: así la
   * miniatura puede enseñar una foto real. Sin brief: las 5 sin recomendada.
   */
  static async propose(prompt: string, hints?: DesignHints): Promise<DirectionProposal> {
    const result = await this.generate(prompt, hints);
    // 2026-10-16: sin brief no se muestran direcciones ni se construye (antes:
    // las 5 sin recomendada y luego colores neutros con datos de relleno).
    if (!result.brief) throw new BriefFailedError(result.failure);
    const brief = result.brief;
    let pool: PoolImage[] = [];
    try {
      pool = await platformService.searchImages(brief.imagery_keywords);
    } catch (e) {
      console.warn('[DesignBriefService] image search failed — proposal without pool:', e);
    }
    const options = buildDirectionOptions({
      palette: brief?.palette ?? null,
      aiDirections: brief?.directions ?? [],
      hints,
      energy: brief?.energy,
      background: brief?.background,
    });
    const rec = options.filter((o) => o.recommended);
    console.log(`[Dirección] propuestas ${rec.map((o) => `${o.id}${o.why ? '' : ' (frase fija)'}`).join(', ')} · fotos: ${pool.length}`);
    return { brief, options, pool, ...(result.recoveredFrom ? { briefRecoveredFrom: result.recoveredFrom } : {}) };
  }

  /**
   * Arma el proyecto con la opción elegida. 2026-10-16: R-A/R-B quitados — una
   * propuesta sin brief (sólo de una espera guardada antes de este cambio) ya
   * no se arma con colores neutros y datos de relleno: se detiene.
   */
  static async applyChoice(
    files: Map<string, string>,
    proposal: DirectionProposal,
    option: DirectionOption,
    uploads: ClientUpload[] = [],
  ): Promise<Map<string, string>> {
    const brief = proposal.brief;
    if (!brief) {
      throw new BriefFailedError({ kind: 'unreadable', reason: 'propuesta guardada sin brief' });
    }
    return this.scaffoldWith(brief, option, proposal.pool ?? [], files, uploads);
  }

  /** Escribe DESIGN.md, CSS (paleta + tema), fuentes, SEO y site.ts con la opción elegida. */
  static scaffoldWith(
    source: DesignBrief,
    option: DirectionOption,
    allPool: PoolImage[],
    files: Map<string, string>,
    uploads: ClientUpload[] = [],
  ): Map<string, string> {
    // Las fotos generales pasan el mismo filtro de estilo que las de objeto
    // (2026-10-15): en la cinematográfica, sólo oscuras (no negras).
    const pool = allPool.filter((img) => fitsPhotoMood(img, option.id));
    if (pool.length < allPool.length) {
      console.log(`[Fotos] ${allPool.length - pool.length} de ${allPool.length} fotos generales no encajan con el estilo ${option.id}: fuera`);
    }
    const pair = currentDirection(option.id).spec.fonts[option.fontPair === 1 ? 1 : 0];
    const colorNotes = [...option.colorNotes];
    if (option.darkNote) {
      colorNotes.unshift('The user\'s brand colors sit on this direction\'s dark neutrals (their light background was replaced on purpose).');
    }
    const brief: DesignBrief = {
      ...source,
      design_direction: option.id,
      font_pair: option.fontPair,
      art_direction: `${option.id}@${option.version}`,
      palette: option.palette,
      fonts: { heading: pair.heading.family, body: pair.body.family },
      color_notes: colorNotes,
    };
    const out = new Map<string, string>();

    // Fotos verificadas (buscadas al proponer) al final de DESIGN.md.
    let designMd = this.toMarkdown(brief);
    this.lastImagePool = pool;
    if (pool.length > 0) {
      designMd = this.appendImagePool(designMd, pool);
      console.log(`[DesignBriefService] image pool: added ${pool.length} verified images to DESIGN.md`);
    } else {
      console.log('[DesignBriefService] image pool empty — DESIGN.md without pool (fallback)');
    }
    // Fotos del cliente (2026-10-15): pedido explícito, con su papel y origen.
    // La portada del cliente desplaza a la de banco.
    designMd = designMd.replace('Use ONLY these images.', 'Use ONLY these stock images, plus the client photos and object photos listed in this file.');
    if (uploads.some((u) => u.roles.includes('hero'))) {
      designMd = designMd
        .replace('HERO (exclusive)', 'stock (the client chose the hero)')
        .replace(/Row 1 is marked HERO[^\n]*/, 'The CLIENT chose the hero photo (see "Client photos"): no stock photo goes in the hero.');
    }
    const clientBlock = clientPhotosBlock(uploads);
    if (clientBlock) {
      designMd = `${designMd.trimEnd()}\n\n${clientBlock}`;
      console.log(`[Fotos] DESIGN.md: ${uploads.length} foto(s) del cliente con su papel`);
    }
    out.set('DESIGN.md', designMd);

    // Una sola fuente de verdad (2026-10-15): el tema se genera desde DESIGN.md
    // en src/theme.css; index.css sólo lo importa y no declara nada de marca.
    const themeFile = buildThemeFile(designMd);
    if (themeFile) out.set(THEME_FILE, themeFile);
    const css = files.get('src/index.css');
    if (typeof css === 'string') out.set('src/index.css', cleanIndexCss(css).css);

    const html = files.get('index.html');
    if (typeof html === 'string') {
      // Brand fonts first, then SEO (title/description/OG/twitter/favicon link).
      const withFonts = this.injectFontLink(html, brief);
      out.set('index.html', this.injectSeo(withFonts, {
        title: this.buildSeoTitle(brief.brand_name, brief.tagline),
        description: this.buildMetaDescription(brief.tagline, brief.tone),
      }));
    }

    // SEO assets: permissive robots.txt + brand favicon (initial over --brand-primary).
    out.set('public/robots.txt', this.robotsTxt());
    const primaryHsl =
      brief.palette.find(c => c.var === '--brand-primary')?.hsl ?? this.SEO_FALLBACK.primaryHsl;
    out.set('public/favicon.svg', this.buildFaviconSvg(brief.brand_name, primaryHsl));

    // 404 con los tokens del tema y en el idioma del sitio, sin IA (2026-10-15).
    if (files.has('src/pages/NotFound.tsx')) {
      out.set('src/pages/NotFound.tsx', notFoundPage(source.language ?? detectLanguage(`${source.tagline} ${source.tone}`)));
    }

    // Single source of truth for the site's contact + brand data.
    out.set('src/data/site.ts', source.facts || source.palette.length > 0 ? this.toSiteTs(brief) : this.placeholderSiteTs());

    console.log(`[Dirección] ${brief.art_direction} · letras ${brief.fonts.heading} + ${brief.fonts.body}` +
      (colorNotes.length ? ` · avisos de color: ${colorNotes.length}` : ''));
    console.log('[DesignBriefService] scaffold produced files:', [...out.keys()],
      '| brand:', brief.brand_name, '| direction:', brief.art_direction,
      '| facts:', brief.facts ? 'from brief' : 'placeholder');
    return out;
  }

  /** Camino sin elección (compatibilidad): la primera recomendada, o suiza sin brief. */
  static async scaffold(
    prompt: string,
    files: Map<string, string>,
    hints?: DesignHints
  ): Promise<Map<string, string> | null> {
    try {
      const proposal = await this.propose(prompt, hints);
      return this.applyChoice(files, proposal, proposal.options[0]);
    } catch (e) {
      if (e instanceof BriefFailedError) return null;
      throw e;
    }
  }
}

/** Lo que ve la pantalla de elección (y se guarda en la espera, para retomar). */
export interface DirectionProposal {
  /** null sólo en esperas guardadas antes del 2026-10-16. */
  brief: DesignBrief | null;
  options: DirectionOption[];
  pool: PoolImage[];
  /** El brief salió al segundo intento: motivo del primero (marca [BRIEF_FAILED:…:recovered]). */
  briefRecoveredFrom?: string;
}

/** Resultado del brief: listo (quizá al segundo intento) o el motivo por el que se detiene. */
export type BriefResult =
  | { brief: DesignBrief; recoveredFrom?: string }
  | { brief: null; failure: { kind: 'api' | 'unreadable'; reason: string } };

/** El brief no salió: la primera generación se detiene con "Empezar de nuevo". */
export class BriefFailedError extends Error {
  readonly kind: 'api' | 'unreadable';
  readonly reason: string;
  constructor(failure: { kind: 'api' | 'unreadable'; reason: string }) {
    super(`brief ${failure.kind}: ${failure.reason}`);
    this.name = 'BriefFailedError';
    this.kind = failure.kind;
    this.reason = failure.reason;
  }
}

export type { DirectionOption };
