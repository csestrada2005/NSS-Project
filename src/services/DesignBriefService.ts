import { tasteToneLine } from '@/utils/tasteTones.js';
import { platformService } from './PlatformService';
import { SupabaseService } from './SupabaseService';
import { callWithRetry, CircuitBreaker, healthProbes, takeChaosHeader } from './forgeRetry';
import { DIRECTIONS, CURRENT_VERSION } from './design/directions.js';
import { currentDirection, directionFontHrefs, buildThemeFile, cleanIndexCss, applyFontOverride, THEME_FILE } from '../utils/directionTheme.js';
import {
  normalizeBrandSheet, applyBrandColors, resolveBrandFonts, fontOverrideLine, brandSheetMarkdown, fontSubstitutions, type FontSubstitution,
  type BrandSheet, type FontOverride,
} from '../utils/brandSheet.js';
import { resolveBaseBackground, ownerRequestedTone } from '../utils/baseBackground.js';
import { blocksMarkdown, blocksTs, formOptions, withInterests } from '../utils/repeatedBlocks.js';
import { withSignatureMotion } from '../utils/signatureMotion.js';
import { buildDirectionOptions, brandBackgroundOf, hasStrongMaterial, type DirectionOption } from '../utils/directionProposal.js';
import { detectLanguage, notFoundPage } from '../utils/notFoundPage.js';
import { clientPhotosBlock, type ClientUpload } from '../utils/clientPhotos.js';
import { sheetChrome, layoutWithoutHeader, sheetAllowsStock } from '../utils/clientSheet.js';
import { productFactsLine, PRODUCT_FEATURES, featuresStatedIn } from '../utils/productFacts.js';
import { fitsPhotoMood, withoutPeople, NO_PEOPLE_TEXT, NO_STOCK_PEOPLE_DIRECTIONS } from '../utils/objectPlan.js';
import { parseComposition, resolveComposition, materialRoles, compositionMarkdown, type Composition } from '../utils/briefComposition.js';
import { HERO_FORMS, allowedHeroForms, chooseHeroForms, resolveHeroForm, heroFormLine, type HeroPhoto } from '../utils/heroForms.js';
import { needsFormDestQuestion, formDestQuestion } from '../utils/formDestination.js';
import { needsStockQuestion, stockQuestion, stockAllowed } from '../utils/stockPhotos.js';
import { needsAgendaQuestion, agendaQuestion } from '../utils/agendaGoogle.js';
import { questionsSystem, questionsUser, parseQuestions, answeredByMaterial, answersLines, MATERIAL_CHARS, type BriefQuestion, type OwnerAnswer } from '../utils/briefQuestions.js';
import { sheetSystem, sheetUser, parseSheet, enforceSheet, sheetMarkdown, sheetSections, type ClientSheet, type SheetReport } from '../utils/sheetRefiner.js';
import { orderPoolForHero } from '../utils/heroPhoto.js';
import { factsStatedIn, droppedFacts, brandNameFor, buildSiteData, siteDataFiles, type StatedFacts } from '../utils/siteData.js';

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
 * Datos del negocio del brief (K2, 2026-10-16): SÓLO lo que el pedido dice
 * (candado factsStatedIn de utils/siteData.js); lo demás null = pendiente.
 */
export type SiteFacts = StatedFacts;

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
  /** Lo que la IA devolvió en `facts`, antes del candado (sólo dentro de readBrief). */
  facts_raw?: unknown;
  /**
   * 6D-1 (2026-10-27): ficha de marca del MATERIAL del cliente (PDF, imágenes), ya validada contra su texto
   * (utils/brandSheet.js). Sin material no existe.
   */
  brand_sheet?: BrandSheet | null;
  /** Letras de la marca que Wyrd sabe servir; ganan a la pareja de la dirección (línea «fonts:» de User overrides). */
  font_override?: FontOverride | null;
  /** 6D-2: lo que el dueño contestó en la pantalla de elección; va en «User overrides» y gana a lo que la IA suponga. */
  owner_answers?: OwnerAnswer[];
  /** 6D-3: protagonista de la portada, firma, función del negocio y secciones; se contrasta con lo que el cliente subió al armar (scaffoldWith). */
  composition?: Composition | null;
  /** 6D-4b: la forma de portada de la propuesta elegida (ya contrastada con las permitidas); va en la composición de DESIGN.md. */
  hero_form?: string;
  /** 6D-P/P3: la ficha del proyecto que el dueño aprobó; va en DESIGN.md como «Ficha del cliente» y su Estructura manda sobre las secciones. */
  client_sheet?: ClientSheet;
  /** E-C: el molde que el material repite (detectado por código, sin IA); Wyrd escribe src/data/<bloque>.ts con sus valores. */
  repeated_blocks?: Array<Record<string, unknown>>;
  /** Qué se sustituyó o no se encontró, para el mensaje final y DESIGN.md. */
  font_notes?: { substitutions: { from: string; to: string }[]; unknown: string[] };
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
  /** E-B: el tono (light|dark) que el lector anotó en cada documento del material; la mayoría pesa en el fondo del sitio. */
  docTones?: (string | null)[];
  /** E-C: bloques que el material repite (detectRepeatedBlocks). */
  blocks?: Array<Record<string, unknown>>;
  /** E-B: pregunta (ya traducida) que la ficha agrega a Pendientes: solo existe el logo para fondo oscuro y el sitio saldrá claro. */
  lightLogoQuestion?: string;
  /** Nombre del proyecto (paso 1 del asistente): la marca, salvo que el pedido escriba otra (K2). */
  projectName?: string;
  /** A4: los archivos que el dueño subió (nombre, papel y medidas), para que la ficha les dé un lugar. */
  uploads?: ClientUpload[];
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
  /**
   * 6D-1: el material del cliente ya leído (AttachmentReader). Con él, el brief arma la ficha de marca y ésta manda sobre el
   * catálogo. Sin él, el brief es EXACTAMENTE el de siempre.
   */
  materialNote?: string;
  /** Archivos que se leyeron truncados (el mensaje final dice cuáles). */
  materialTruncated?: string[];
  /** 6D-2: respuestas del dueño a las preguntas previas (pantalla de preguntas); entran al prompt del brief y a DESIGN.md. */
  ownerAnswers?: OwnerAnswer[];
  /** 6D-P/P3: la ficha aprobada en la pantalla «Tu Prompt» (con ella el brief trabaja sobre la ficha y no sobre el texto suelto). */
  sheet?: ClientSheet;
  /** 6D-4b: fotos del cliente ya conocidas al proponer (para calcular las formas de portada permitidas). */
  photos?: HeroPhoto[];
  /** Los archivos del proyecto que son material (para retomar una espera guardada y pasarlos a la construcción). */
  /** Z2: `choices` = el papel que el dueño eligió por archivo (solo los que no son «Que Wyrd decida»); `hints` = pista para el lector. */
  material?: { assetIds: string[]; choices?: Record<string, import('../utils/materialRoles.js').MaterialChoice>; hints?: Record<string, string> };
}

/**
 * Aplica los hints de color de forma determinista sobre un brief ya
 * validado — nunca antes: no hay nada que corregir si el modelo falló, y
 * `generate()` ya devuelve null en ese caso. Pura y exportada para
 * testearla sin red (DesignBriefService.test.ts).
 */
/** A5: los bloques repetidos con el campo interes (la opción del formulario de cada elemento), si la ficha define el selector. */
const blocksOf = (brief: { repeated_blocks?: unknown[]; client_sheet?: ClientSheet }) =>
  (brief.repeated_blocks ?? []).map((b) => withInterests(b as never, formOptions(brief.client_sheet)));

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
  'warm-institutional',
  'handmade-tender',
  'street-maximalist',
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

    if (!tagline || !tone || !imagery || !design_direction) return null;
    if (!VALID_DIRECTIONS.has(design_direction)) {
      // Keep the pipeline resilient to a slightly off value — fall back to a
      // safe default rather than discarding the whole brief.
      design_direction = 'minimal-swiss';
    }

    // Direcciones de arte v1 (2026-10-14): parejas FIJAS por dirección; la IA
    // sólo elige 0 o 1. Las fuentes que invente se ignoran.
    const rawPair = firstDir?.font_pair ?? o.font_pair;
    const pairs = DIRECTIONS[design_direction].versions[CURRENT_VERSION].fonts;
    const asked = Number(rawPair);
    const font_pair = Number.isInteger(asked) && asked >= 0 && asked < pairs.length ? asked : 0;
    const pair = pairs[font_pair];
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

    // Datos del negocio: crudos aquí; readBrief les pasa el candado con el
    // pedido (sólo queda lo que el usuario escribió).
    const facts_raw = o.facts && typeof o.facts === 'object' ? o.facts : undefined;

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
      brand_name: brand_name ?? '',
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
      ...(facts_raw ? { facts_raw } : {}),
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
    // 6D-2: lo que el dueño contestó antes de proponer; manda sobre lo que la IA suponga (tono, público, precio, oferta…).
    const ownerLine = hints?.ownerAnswers?.length
      ? '\nThe OWNER ANSWERED these questions before this brief. Their answers are facts about the business and WIN over any assumption: use them for the tone, the audience, ' +
        'the price positioning, the energy and which art directions to propose.\n' + answersLines(hints.ownerAnswers).join('\n')
      : '';
    // 6D-4b: cada propuesta elige UNA forma de portada; el código la contrasta con las permitidas por el material y obliga a que las dos difieran cuando se puede.
    const heroFormsLine = '\nHERO FORMS (each direction\'s "hero_form" is ONE of these ids, chosen for that proposal\'s concept and for the protagonist you pick in "composition"; the two directions should use DIFFERENT forms; Wyrd checks your choice against what the client material allows):\n' +
      Object.entries(HERO_FORMS).map(([id, rule]) => `- ${id}: ${rule}`).join('\n') +
      tasteToneLine();
    const fixedLine = fixedDirection
      ? `\nThe design direction is ALREADY CHOSEN by the user: "${fixedDirection}". The first entry of "directions" MUST be it.`
      : '';
    const axesLine = '\nAny direction can be light or dark: the background comes from the request, then the brand\'s own background color, and only then from the direction (Editorial in dark is the "cinema luxury" look).' +
      '\nDirections and what they suit (price · tone · visitor · density):\n' +
      Object.entries(DIRECTIONS).filter(([, d]) => !d.versions[CURRENT_VERSION].assets.requiresStrongMaterial || hasStrongMaterial(hints?.photos)).map(([id, d]) => {
        const v = d.versions[CURRENT_VERSION];
        return `- ${id}: ${v.axes.price} · ${v.axes.tone} · ${v.axes.visitor} · ${v.axes.density}. Fonts: ${v.fonts.map((p, i) => `${i} = ${p.heading.family} + ${p.body.family}`).join('; ')}`;
      }).join('\n');
    // 6D-1: con el material del cliente, la ficha de marca. Sin material, nada de esto entra al prompt.
    const note = hints?.materialNote?.trim() ? hints.materialNote.trim().slice(0, 120_000) : '';
    const materialLine = note
      ? '\nThe user ATTACHED the client\'s own files (see CLIENT MATERIAL in the message). They are the source of truth for the brand: ' +
        'colors, fonts, claim, tone, audience and the sections / form fields the client asks for. They win over any catalog default. ' +
        'Fill "brand_sheet" ONLY with what the material literally states: never invent a hex code, a font or a claim.'
      : '';
    // 6D-3: las tres decisiones de este negocio antes de diseñar (protagonista, firma, función) y las secciones que salen de ahí.
    const compositionShape =
      '  "composition": {        // three decisions for THIS business, made BEFORE the design\n' +
      '    "protagonist": { "kind": "client_photo" | "product" | "illustration" | "logo" | "big_text" | "the_tool", "why": string },   // what dominates the first screen. client_photo / logo / illustration ONLY if ' + (note ? 'the request or the CLIENT MATERIAL' : 'the request') + ' mentions that asset; "the_tool" only when the product is software\n' +
      '    "signature": { "idea": string, "source": string, "kit_piece": null } | null,   // ONE custom distinctive element (write \"idea\" in plain words for the business owner, no design jargon) drawn from the ' + (note ? 'material' : 'business') + ' (a stroke of the logo, a pattern, an object of THIS trade); "source" says exactly where it comes from. Test: if a competitor\'s name would make it still work, it is generic: return null. Never grain, custom cursors, intros or mono labels\n' +
      '    "function": { "kind": "lead_form" | "whatsapp_order" | "catalog" | "contact_only", "area": string | null },   // the action that does the work of the business. ONLY these four: Wyrd cannot build quote calculators, AI advisors, payments or bookings here\n' +
      '    "later": [string],      // what the owner asked for that is NOT one of those four (a quote calculator, an AI advisor, online payment…), a few words each, in the language of the request; [] if none\n' +
      '    "sections": [string]    // 3 to 7 section names derived from the function' + (note ? ' and from what the material asks for' : '') + ', in the language of the request\n' +
      (note ? '  },\n' : '  }\n');
    const brandSheetShape = note
      ? '  "brand_sheet": {         // ONLY what the CLIENT MATERIAL states; empty arrays / null / "" for anything it does not say\n' +
        '    "colors": [ { "hex": "#RRGGBB", "role": "primary" | "accent" | "background" | "text" | "other", "name": string | null } ],   // ONLY hex codes WRITTEN in the material\n' +
        '    "fonts": [ { "name": string, "role": "heading" | "body", "weight": number | null } ],   // ONLY font names WRITTEN in the material (a paid font is fine: Wyrd substitutes it)\n' +
        '    "claim": string,       // the brand claim / slogan exactly as written ("" if none)\n' +
        '    "audience": string,    // who the client sells to, 1 short line ("" if not stated)\n' +
        '    "sections": [string],  // sections / pages the client asks for\n' +
        '    "form_fields": [string],   // fields the client wants in the contact / lead form\n' +
        '    "logo_rules": string,  // rules for using the logo ("" if none)\n' +
        '    "avoid": [string]      // what the client forbids (stock photos, certain claims, partner logos without permission…)\n' +
        '  }\n'
      : '';

    const system =
      'You are a brand and design director. Given a short product description, ' +
      'produce a concise, opinionated design brief coherent with the product\'s ' +
      'domain. Respond with ONLY a raw JSON object (no markdown, no code fences, ' +
      `no prose) with EXACTLY this shape:${pinnedPrimaryLine}${positioningLine}${fixedLine}${axesLine}${materialLine}${ownerLine}${heroFormsLine}\n` +
      '{\n' +
      '  "brand_name": string | null,   // the business name ONLY if the description writes it; otherwise null (never invent a name)\n' +
      '  "tagline": string,\n' +
      '  "tone": string,         // 1 line: how the copy should sound (deduce it from the description, price and visitor)\n' +
      '  "energy": "calm" | "loud",   // the character this business needs (calm: serene, quiet; loud: intense, forceful); both directions must suit it\n' +
      '  "background": "light" | "dark" | "none",   // ONLY what the description explicitly asks for the background ("dark style", "white background"); "none" if it says nothing\n' +
      '  "colors_from_description": boolean,   // true only if the description names brand colors\n' +
      '  "digital_product": boolean,   // true only if what the business sells/offers is an app, website or software\n' +
      '  "product_features": [],   // ONLY features the description itself names, from: "notifications", "scan" (QR/scanning), "payments" (paying in the app). Never add one the text does not say\n' +
      '  "directions": [         // EXACTLY 2 DIFFERENT art directions from the list above, best first. They must differ clearly (light vs dark, serif vs sans, square vs rounded, calm vs loud), never two quiet light ones\n' +
      '    { "id": string, "font_pair": integer (the index of a Fonts pair listed for that direction), "why": string, "hero_form": string,  // hero_form: ONE id from HERO FORMS below. why: ONE short sentence for the user, in the language of the description, about THIS business (never generic), saying how the site will FEEL to a visitor; plain words: NO font names and no design jargon (serif, grid, layout, hero)\n' +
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
      '  "imagery_keywords": [string, string, string],  // 3-4 CONCRETE, photographable search terms derived from the domain and imagery, ALWAYS IN ENGLISH even when the request is in Spanish (Unsplash only understands English: "mexican sweet bread", never "conchas mexicanas"); about the product or the work, never the city or the culture (e.g. bakery: ["artisan bread", "bakery interior", "pastry closeup", "baker hands dough"])\n' +
      '  "facts": {              // ONLY contact data WRITTEN in the description. Anything it does not say is null — NEVER invent a phone, address, email, hours or social account\n' +
      '    "address": { "street": string | null, "city": string | null, "country": string | null },\n' +
      '    "phone": string | null,\n' +
      '    "whatsapp": string | null,\n' +
      '    "email": string | null,\n' +
      '    "hours": [ { "days": string, "open": string, "close": string } ] | null,   // only if the description gives hours\n' +
      '    "social": { "instagram": string | null, "facebook": string | null, "tiktok": string | null }\n' +
      '  },\n' + compositionShape + brandSheetShape +
      '}\n' +
      'The hsl values must be raw HSL channels WITHOUT the hsl() wrapper (e.g. ' +
      '"210 40% 96%"), so they can be dropped straight into CSS variables. ' +
      'Ensure --brand-fg has strong contrast against --brand-bg. The tagline is ' +
      'marketing copy you may write, but specific to THIS business: no generic ' +
      'phrases ("take your business to the next level", "quality and service").';

    const userContent = `PRODUCT DESCRIPTION:\n${prompt}` + (note ? `\n\nCLIENT MATERIAL (text read from the client's own files):\n${note}` : '') +
      (hints?.sheet ? `\n\nAPPROVED PROJECT SHEET (the owner reviewed it; it wins over your assumptions about what the business offers, its sections and its copy):\n${sheetMarkdown(hints.sheet)}` : '');
    let retryNote = '';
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
          max_tokens: materialLine ? 3600 : 2000,
          system,
          messages: [{ role: 'user', content: userContent + retryNote }],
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
      retryNote =
        `\n\nYOUR PREVIOUS RESPONSE COULD NOT BE USED (${read.reason}). Respond ONLY with the raw JSON ` +
        'object of the exact shape described: no prose, no code fences, no trailing commas, every string closed.';
    }
    return { brief: null, failure: { kind: 'unreadable', reason: firstReason ?? 'brief ilegible' } };
  }

  /**
   * La ficha de marca sobre el brief (6D-1). Lo que la IA puso y no está en el material se quita (normalizeBrandSheet). Los
   * colores de la marca fijan el principal y el acento — salvo que el usuario ya haya tecleado/elegido los suyos en el asistente,
   * que ganan —; el claim escrito en el material pasa a ser el lema; las letras que Wyrd sirve ganan a la pareja de la dirección.
   */
  private static withBrandSheet(brief: DesignBrief, rawSheet: unknown, hints: DesignHints | undefined, note: string): DesignBrief {
    const sheet = normalizeBrandSheet(rawSheet, note);
    // Aunque no salga ficha, un archivo truncado se avisa (la lectura quedó incompleta).
    this.brandNotices = { substituted: [], unknownFonts: [], truncated: hints?.materialTruncated ?? [] };
    if (!sheet) {
      console.log('[Marca] el material no dejó una ficha de marca válida: el brief sigue como siempre');
      return brief;
    }
    if (sheet.dropped.length > 0) console.warn('[Marca] la ficha traía datos que NO están en el material y se quitaron:', sheet.dropped.join(' | '));
    const userPinned = Boolean(hints?.pinnedPalette || hints?.pinnedPrimaryHsl || hints?.pinnedAccentHsl);
    const colored = !userPinned && sheet.colors.length > 0 ? applyBrandColors(brief.palette, sheet) : null;
    const fonts = resolveBrandFonts(sheet.fonts);
    this.brandNotices = {
      substituted: fonts.substitutions, unknownFonts: fonts.unknown, truncated: hints?.materialTruncated ?? [],
    };
    console.log(`[Marca] ficha: ${sheet.colors.length} color(es) con HEX${colored ? ` (principal ${colored.applied.primary ?? '-'}, acento ${colored.applied.accent ?? '-'})` : userPinned ? ' (el usuario ya eligió los suyos: ganan)' : ''}` +
      ` · letras ${fonts.override ? Object.values(fonts.override).map((f) => `${f.family} ${f.weight}`).join(' + ') : 'las de la dirección'}` +
      `${fonts.substitutions.length ? ` · sustituidas: ${fonts.substitutions.map((s) => `${s.from}→${s.to}`).join(', ')}` : ''}` +
      `${sheet.claim ? ` · claim: «${sheet.claim}»` : ''}`);
    return {
      ...brief,
      ...(colored ? { palette: colored.palette, colors_from_description: true } : {}),
      tagline: sheet.claim || brief.tagline,
      brand_sheet: sheet,
      font_override: fonts.override,
      font_notes: { substitutions: fonts.substitutions, unknown: fonts.unknown },
    };
  }

  /** Avisos de la ficha para el mensaje final de la primera generación (se leen una vez). */
  private static brandNotices: { substituted: { from: string; to: string }[]; unknownFonts: string[]; truncated: string[] } =
    { substituted: [], unknownFonts: [], truncated: [] };

  /** 6D-3: lo que el dueño pidió y Wyrd no construye aquí; el mensaje final lo dice. */
  private static compositionLater: string[] = [];

  static takeCompositionLater() {
    const l = this.compositionLater;
    this.compositionLater = [];
    return l;
  }

  static takeBrandNotices() {
    const n = this.brandNotices;
    this.brandNotices = { substituted: [], unknownFonts: [], truncated: [] };
    return n;
  }

  /** Lee y valida la respuesta del brief: el brief listo, o el motivo por el que no sirve. */
  private static readBrief(
    data: any,
    prompt: string,
    hints?: DesignHints,
  ): { brief: DesignBrief; reason?: undefined } | { brief: null; reason: string } {
    // K2 (2026-10-16): candado de datos y nombre — lo que el pedido no dice no existe.
    try {
      const text: string = data?.content?.[0]?.text ?? '';
      if (!text) return { brief: null, reason: 'respuesta vacía' };

      const parsed = JSON.parse(this.sanitizeJson(this.extractJsonObject(text)));
      let brief = this.validate(parsed);
      if (!brief) return { brief: null, reason: 'el JSON no tiene la forma del brief' };
      brief = applyPaletteHints(brief, hints);
      brief = { ...brief, composition: parseComposition((parsed as { composition?: unknown }).composition) };
      // 6D-P/P3: con ficha aprobada, su Estructura es la lista de secciones (la IA solo decide el aspecto) y la ficha viaja en el brief.
      if (hints?.sheet) {
        const names = sheetSections(hints.sheet);
        brief = { ...brief, client_sheet: hints.sheet, ...(brief.composition && names.length > 0 ? { composition: { ...brief.composition, sections: names } } : {}) };
      }
      if (hints?.blocks?.length) brief = { ...brief, repeated_blocks: hints.blocks };
      // 6D-1: con material del cliente, la ficha de marca (validada contra su texto) manda sobre el catálogo, y los datos del
      // negocio que el material escribe (teléfono, correo…) cuentan como "escritos" para el candado.
      const material = hints?.materialNote?.trim() ?? '';
      if (material) brief = this.withBrandSheet(brief, (parsed as { brand_sheet?: unknown }).brand_sheet, hints, material);
      const facts = factsStatedIn(material ? `${prompt}\n${material}` : prompt, brief.facts_raw);
      const dropped = droppedFacts(brief.facts_raw, facts);
      if (dropped.length > 0) console.warn(`[Datos] el candado quitó (no estaban en el pedido): ${dropped.join(', ')}`);
      const name = brandNameFor({ prompt, aiName: brief.brand_name, projectName: hints?.projectName });
      if (!name) console.warn('[Datos] sin nombre de marca en el pedido y el del proyecto es genérico: queda pendiente');
      brief = { ...brief, brand_name: name ?? '', facts, language: detectLanguage(prompt) };
      delete brief.facts_raw;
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
      `- **Name:** ${brief.brand_name || '(pending — the owner has not given it yet: render it with <SiteFact field="name" />, never invent one)'}`,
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
        ? [`- **${this.fontPairOf(brief).mono?.full ? 'Handwritten accents (font-mono, short notes only)' : 'Labels (mono)'}:** ${directionFontHrefs(this.fontPairOf(brief)).monoFamily}`,
          brief.font_override
            ? `- The brand's own fonts (line "fonts:" in User overrides) replace the art direction's pair: never add another font.`
            : `- Fixed pair of the art direction: never add another font.`]
        : []),
      ``,
      ...(brief.color_notes && brief.color_notes.length > 0
        ? [`## Color notes`, ``, ...brief.color_notes.map((n) => `- ${n}`), ``]
        : []),
      ...(brief.brand_sheet ? [brandSheetMarkdown(brief.brand_sheet, brief.font_notes)] : []),
      ...(brief.art_direction && brief.composition ? [compositionMarkdown(brief.composition, brief.hero_form ? heroFormLine(brief.hero_form) : '', { sheetText: brief.client_sheet ? sheetMarkdown(brief.client_sheet) : '', hasWhatsapp: !!brief.facts?.whatsapp })] : []),
      ...(brief.art_direction && brief.client_sheet ? [sheetMarkdown(brief.client_sheet)] : []),
      ...(brief.art_direction && brief.repeated_blocks?.length ? [blocksMarkdown(blocksOf(brief))] : []),
      ...(brief.art_direction
        ? [`## User overrides`, ``,
          `Changes the user explicitly asked for. They win over the art direction; never "correct" them back.`, ``,
          ...(brief.font_override ? [fontOverrideLine(brief.font_override)] : []),
          ...answersLines(brief.owner_answers),
          ...(!brief.font_override && !brief.owner_answers?.length ? [`- (none yet)`] : []), ``]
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
    return currentDirection(brief.design_direction).spec.fonts[brief.font_pair ?? 0] ?? currentDirection(brief.design_direction).spec.fonts[0];
  }

  /** La pareja de la dirección con las letras de la marca encima (6D-1); sin override, la de la dirección tal cual. */
  static effectivePair(brief: DesignBrief) {
    return applyFontOverride(this.fontPairOf(brief), brief.font_override);
  }

  /** Build a Google Fonts stylesheet URL for the heading + body families. */
  static buildFontHref(brief: DesignBrief): string {
    // Direcciones v1: sólo los pesos de la pareja fija (≤3), con su ancho si lo trae.
    if (brief.art_direction) return directionFontHrefs(this.effectivePair(brief)).main;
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
        ? `    <link rel="stylesheet" ${marker} href="${directionFontHrefs(this.effectivePair(brief)).mono}" />\n`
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
    return brandName ? `${brandName} — ${tagline}` : tagline;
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
      // La foto 1 es el hero exclusivo: va al frente la que tiene que ver con lo buscado.
      // «No» a las fotos de Unsplash: no se busca nada en el banco (el pool queda vacío, como si la búsqueda hubiera fallado).
      if (stockAllowed(hints?.ownerAnswers)) pool = orderPoolForHero(await platformService.searchImages(brief.imagery_keywords), brief.imagery_keywords);
      else console.log('[Fotos] el dueño dijo no a Unsplash: sin búsqueda en el banco');
      // 6D-L/3: si el pedido o el material dicen «sin gente», el banco no trae fotos de personas.
      if (NO_PEOPLE_TEXT.test(`${prompt}
${JSON.stringify(brief.brand_sheet ?? {})}`)) {
        const kept = withoutPeople(pool);
        if (kept.length < pool.length) console.log(`[Fotos] ${pool.length - kept.length} de ${pool.length} con personas: fuera (el pedido o el material piden sin gente)`);
        pool = kept;
      }
    } catch (e) {
      console.warn('[DesignBriefService] image search failed — proposal without pool:', e);
    }
    // E-B: el fondo base lo decide, en orden, el pedido, la estética del material, las piezas del cliente y por último el color de marca con papel de fondo.
    // 6E-F · Y4: el «pedido» lo calcula el código sobre lo que escribió el dueño (descripción y respuestas), no el campo background de la IA.
    const ownerText = [prompt, ...(hints?.ownerAnswers ?? []).map((a) => a.answer)].join('\n');
    const base = resolveBaseBackground({ requested: ownerRequestedTone(ownerText) ?? 'none', material: `${ownerText}\n${hints?.materialNote ?? ''}`, docTones: hints?.docTones, brandBackground: brandBackgroundOf(brief?.brand_sheet) });
    console.log(`[Fondo] base ${base.base ?? 'la dirección decide'} (${base.source})${base.brandBgDemoted ? ' · el color de marca con papel de fondo pinta bloques con peso, no el sitio' : ''}`);
    const options = buildDirectionOptions({
      palette: brief?.palette ?? null,
      aiDirections: brief?.directions ?? [],
      hints,
      energy: brief?.energy,
      background: base.source === 'marca' || !base.base ? 'none' : base.base,
      brandBackground: base.source === 'marca' ? base.base : null,
      strongMaterial: hasStrongMaterial(hints?.photos),
    });
    const rec = options.filter((o) => o.recommended);
    // 6D-4b: la forma de portada de cada propuesta, de las permitidas por el protagonista y el material.
    const comp = resolveComposition(brief.composition, { hasClientPhotos: (hints?.photos?.length ?? 0) > 0, ...materialRoles(hints?.photos, { rolesPending: true }) });
    if (comp && rec.length > 0) {
      const allowed = allowedHeroForms({ protagonist: comp.protagonist.kind, functionKind: comp.function.kind, kitPiece: comp.signature?.kit_piece, photos: hints?.photos });
      const { forms, changed } = chooseHeroForms(allowed, rec.map((o) => (o as { aiHeroForm?: string | null }).aiHeroForm));
      rec.forEach((o, i) => { (o as { heroForm?: string }).heroForm = forms[i]; });
      console.log(`[Portada] permitidas: ${allowed.join(', ')} · propuestas: ${forms.slice(0, rec.length).join(' / ')}${changed.some(Boolean) ? ' (la IA eligió una no permitida o repetida: se cambió)' : ''}`);
    }
    console.log(`[Dirección] propuestas ${rec.map((o) => `${o.id}${o.why ? '' : ' (frase fija)'}`).join(', ')} · fotos: ${pool.length}`);
    return { brief, options, pool, ...(hints?.ownerAnswers?.length ? { answers: hints.ownerAnswers } : {}), ...(result.recoveredFrom ? { briefRecoveredFrom: result.recoveredFrom } : {}) };
  }

  /**
   * 6D-2: de 0 a 5 preguntas, cada una con 3 respuestas y la primera recomendada, ANTES de proponer los estilos. Falla en silencio ([]): sin
   * preguntas se va directo a la pantalla de estilos y nunca se bloquea la generación por esto.
   */
  static async askQuestions(prompt: string, hints?: DesignHints): Promise<BriefQuestion[]> {
    try {
      const response = await platformService.callForgeChat({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1800,
        system: questionsSystem(),
        messages: [{ role: 'user', content: questionsUser(prompt, hints?.materialNote) }],
      });
      const body = await response.json();
      const asked = parseQuestions(body?.content?.[0]?.text ?? '');
      // Z6/E1: una pregunta cuyos términos ya están juntos en el material no se hace.
      const questions = asked.filter((q) => !answeredByMaterial(q.q, hints?.materialNote));
      if (questions.length < asked.length) console.log(`[Preguntas] ${asked.length - questions.length} ya respondida(s) por el material: fuera`);
      // Bloque 3: formulario simple → la pregunta fija «¿A dónde llega?» va primero (no cuenta contra el tope de 5 de la IA).
      // Agenda dudosa: pregunta fija «¿dónde se guardan las citas?»; gana sobre la del formulario.
      if (needsAgendaQuestion(prompt)) questions.unshift(agendaQuestion(prompt));
      else if (needsFormDestQuestion(prompt)) questions.unshift(formDestQuestion(prompt));
      // Sin fotos del cliente: pregunta fija «¿fotos de Unsplash?» al final (no cuenta contra el tope de 5 de la IA).
      if (needsStockQuestion(hints?.photos)) questions.push(stockQuestion(prompt));
      console.log(`[Preguntas] ${questions.length} pregunta(s) antes de generar`);
      return questions;
    } catch (e) {
      console.warn('[Preguntas] no se pudieron preparar: se sigue sin preguntas', e);
      return [];
    }
  }

  /**
   * 6D-P/P2b: la ficha del proyecto (refinador de prompt). Una llamada (Sonnet) con el texto, las respuestas y el material completo;
   * el código revisa lo que escribió (enforceSheet). Falla en silencio (null): la generación sigue con la descripción. Todavía NO la llama
   * el flujo: la pantalla «Tu Prompt» y la aprobación son P3.
   */
  static async refineSheet(prompt: string, hints?: DesignHints): Promise<{ sheet: ClientSheet; markdown: string; report: SheetReport; fontNotes: FontSubstitution[] } | null> {
    const input = { prompt, projectName: hints?.projectName, answers: hints?.ownerAnswers, material: hints?.materialNote?.trim().slice(0, MATERIAL_CHARS), uploads: hints?.uploads };
    try {
      const call = await callWithRetry({
        label: '[DesignBriefService] ficha',
        breaker: new CircuitBreaker(healthProbes(async () => (await SupabaseService.getInstance().getAuthHeader()).Authorization)),
        timeoutMs: 120_000,
        doCall: (attemptSignal) => platformService.callForgeChat({
          model: 'claude-sonnet-4-6',
          max_tokens: 8000,
          system: sheetSystem(),
          messages: [{ role: 'user', content: sheetUser(input) }],
        }, attemptSignal, takeChaosHeader()),
      });
      if ('finalError' in call) {
        console.warn(`[Ficha] la IA no respondió (${call.finalError}): se sigue con la descripción`);
        return null;
      }
      const usage = (call.data as { usage?: { input_tokens?: number; output_tokens?: number } })?.usage;
      const raw = (call.data as { content?: { text?: string }[] })?.content?.[0]?.text ?? '';
      const parsed = parseSheet(raw);
      if (!parsed) {
        console.warn(`[Ficha] ilegible (entrada ${usage?.input_tokens ?? '?'} / salida ${usage?.output_tokens ?? '?'} tokens): se sigue con la descripción`);
        return null;
      }
      const { sheet, report } = enforceSheet(parsed, input);
      if (hints?.lightLogoQuestion && !sheet.pending.some((p) => p.t === hints.lightLogoQuestion)) sheet.pending.push({ t: hints.lightLogoQuestion });
      console.log(`[Ficha] tokens entrada ${usage?.input_tokens ?? '?'} · salida ${usage?.output_tokens ?? '?'} · propuestas ${report.proposed} · quitadas ${report.removed.length} · pasadas a propuesta ${report.demoted.length} · restituidas ${report.restored} · pendientes añadidos ${report.pendingAdded}`);
      for (const d of report.demoted) console.log(`[Ficha] pasada a propuesta: «${d.line.slice(0, 80)}» (${d.why})`);
      for (const r of report.removed) console.log(`[Ficha] regla ${r.rule}: se quita «${r.line.slice(0, 80)}» (${r.why})`);
      // A7: lo que el manual pide en letras de paga y Wyrd sustituye: se le dice al dueño en «Tu Prompt» (no es parte de la ficha).
      return { sheet, markdown: sheetMarkdown(sheet), report, fontNotes: fontSubstitutions(`${prompt}
${input.material ?? ''}`) };
    } catch (e) {
      console.warn('[Ficha] no se pudo armar: se sigue con la descripción', e);
      return null;
    }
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
    return this.scaffoldWith(proposal.answers?.length ? { ...brief, owner_answers: proposal.answers } : brief, option, proposal.pool ?? [], files, uploads);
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
    let pool = allPool.filter((img) => fitsPhotoMood(img, option.id));
    // 6D-L/3: la dirección prohíbe gente de banco, o las respuestas del dueño piden «sin gente».
    if (NO_STOCK_PEOPLE_DIRECTIONS.has(option.id) || NO_PEOPLE_TEXT.test(JSON.stringify(source.owner_answers ?? []))) {
      const kept = withoutPeople(pool);
      if (kept.length < pool.length) console.log(`[Fotos] ${pool.length - kept.length} de ${pool.length} con personas: fuera (${option.id} no usa gente de banco)`);
      pool = kept;
    }
    if (pool.length < allPool.length) {
      console.log(`[Fotos] ${allPool.length - pool.length} de ${allPool.length} fotos generales no encajan con el estilo ${option.id}: fuera`);
    }
    // 6D-1: las letras de la marca (si Wyrd las sirve) van sobre la pareja de la dirección elegida.
    const pair = applyFontOverride(currentDirection(option.id).spec.fonts[option.fontPair] ?? currentDirection(option.id).spec.fonts[0], source.font_override);
    const colorNotes = [...option.colorNotes];
    if (option.darkNote) {
      colorNotes.unshift('The user\'s brand colors sit on this direction\'s dark neutrals (their light background was replaced on purpose).');
    }
    // 6D-3: la composición se contrasta con lo que el cliente de verdad subió (foto del cliente sin fotos → texto grande).
    const composition = resolveComposition(source.composition, { hasClientPhotos: uploads.length > 0, ...materialRoles(uploads) });
    if (composition?.adjusted) console.log(`[Composición] protagonista ajustado: ${composition.adjusted}`);
    this.compositionLater = composition?.later ?? [];
    // 6D-4b: la forma de portada se vuelve a contrastar con las fotos que de verdad quedaron (el usuario pudo subir o quitar mientras elegía).
    let heroForm: string | undefined;
    if (composition && (option as { heroForm?: string }).heroForm) {
      const allowed = allowedHeroForms({ protagonist: composition.protagonist.kind, functionKind: composition.function.kind, kitPiece: composition.signature?.kit_piece, photos: uploads });
      heroForm = resolveHeroForm((option as { heroForm?: string }).heroForm, allowed, null);
      if (heroForm !== (option as { heroForm?: string }).heroForm) console.log(`[Portada] ${(option as { heroForm?: string }).heroForm} ya no está permitida con las fotos finales: ${heroForm}`);
    }
    // E-D: si la firma es una imagen ancha del cliente, el código elige la pieza con movimiento (y los puntos solo si el lector los dio).
    const motion = withSignatureMotion(composition, uploads, source.repeated_blocks);
    if (motion.motion) console.log(`[Firma] ${motion.motion.piece} · ${motion.motion.name} (${motion.motion.ratio}:1)${motion.motion.points.length ? ` · ${motion.motion.points.length} puntos tocables` : ' · sin puntos'}`);
    else if (composition?.signature) console.log('[Firma] estática (el archivo no es una imagen ancha de 4:1 o más)');
    const brief: DesignBrief = {
      ...source,
      composition: motion.composition,
      ...(heroForm ? { hero_form: heroForm } : {}),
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
    // La ficha prohíbe stock: no se ofrece el pool (el revisor marca cualquier URL de stock con esta misma bandera).
    const stockOk = sheetAllowsStock(designMd);
    if (!stockOk && pool.length > 0) console.log(`[Fotos] la ficha prohíbe fotos de stock: sin pool (${pool.length} fotos descartadas)`);
    this.lastImagePool = stockOk ? pool : [];
    if (stockOk && pool.length > 0) {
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
    // Z6/E: con «sin menú» en la ficha, la plantilla tampoco dibuja su encabezado («App Name»).
    const layout = files.get('src/components/layout/Layout.tsx');
    if (typeof layout === 'string' && sheetChrome(designMd).noHeader) out.set('src/components/layout/Layout.tsx', layoutWithoutHeader(layout));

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
    out.set('public/favicon.svg', this.buildFaviconSvg(brief.brand_name || brief.tagline, primaryHsl));

    // 404 con los tokens del tema y en el idioma del sitio, sin IA (2026-10-15).
    if (files.has('src/pages/NotFound.tsx')) {
      out.set('src/pages/NotFound.tsx', notFoundPage(source.language ?? detectLanguage(`${source.tagline} ${source.tone}`)));
    }

    // Single source of truth for the site's contact + brand data.
    // K2: datos del negocio = site.json (sólo Wyrd) + site.ts y SiteFact.tsx generados.
    const siteData = buildSiteData({
      name: brief.brand_name || null,
      tagline: brief.tagline,
      facts: brief.facts,
      lang: brief.language,
    });
    // Z2: el logo que el dueño subió (o que Wyrd reconoció) es el logo de site.json.
    const logo = uploads.find((u) => u.roles.includes('logo'))?.url;
    if (logo) siteData.logo = logo;
    // K4: nace con catalog.ts (useCatalog) y el archivo de ejemplos vacío que llena la IA.
    for (const [path, content] of siteDataFiles(siteData, { withExamples: true })) out.set(path, content);
    // E-D: el SVG de la firma, ya convertido en componente (solo si tiene trazos y nada que ejecute).
    if (motion.motion?.component) out.set(motion.motion.component.path, motion.motion.component.content);
    // E-C: el molde repetido del material: Wyrd escribe los datos tal cual (con la imagen que coincide por nombre); la sección solo los pinta.
    for (const block of blocksOf(brief)) {
      const data = blocksTs(block, uploads);
      out.set(data.path, data.content);
    }

    console.log(`[Dirección] ${brief.art_direction} · letras ${brief.fonts.heading} + ${brief.fonts.body}` +
      (colorNotes.length ? ` · avisos de color: ${colorNotes.length}` : ''));
    console.log('[DesignBriefService] scaffold produced files:', [...out.keys()],
      '| brand:', brief.brand_name, '| direction:', brief.art_direction,
      '| datos del pedido:', brief.facts ? Object.entries(brief.facts).filter(([, v]) => v && (typeof v !== 'object' || Object.values(v).some(Boolean))).map(([k]) => k).join(', ') || 'ninguno' : 'ninguno');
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
  /** 6D-2: lo que el dueño contestó antes de proponer (se guarda con la espera). */
  answers?: OwnerAnswer[];
  /** El brief salió al segundo intento: motivo del primero (marca [BRIEF_FAILED:…:recovered]). */
  briefRecoveredFrom?: string;
}

/** Resultado del brief: listo (quizá al segundo intento) o el motivo por el que se detiene. */
export type BriefResult =
  | { brief: DesignBrief; recoveredFrom?: string }
  | { brief: null; failure: { kind: 'api' | 'unreadable'; reason: string } };

/** El brief no salió: la primera generación se detiene con "Empezar de nuevo". */
export class BriefFailedError extends Error {
  readonly kind: 'api' | 'unreadable' | 'material';
  readonly reason: string;
  constructor(failure: { kind: 'api' | 'unreadable' | 'material'; reason: string }) {
    super(`brief ${failure.kind}: ${failure.reason}`);
    this.name = 'BriefFailedError';
    this.kind = failure.kind;
    this.reason = failure.reason;
  }
}

export type { DirectionOption };
