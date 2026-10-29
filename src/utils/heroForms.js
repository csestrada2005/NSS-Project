// 6D-4b-1 (2026-10-28): formas de portada. El código calcula las formas PERMITIDAS (tabla fija: protagonista + material + función + firma);
// la IA elige UNA por propuesta según el concepto; el código verifica que esté entre las permitidas y el lint revisa que la portada
// construida corresponda. Este archivo es la parte sin IA: la tabla, la elección entre dos propuestas, la línea de DESIGN.md y la
// detección (heurística, para medir) de qué forma tiene una portada ya escrita.
import { declaredSignaturePiece } from './briefComposition.js';
import { parseClientPhotos } from './clientPhotos.js';

/** Cada forma con su regla para la IA (inglés: es lo que lee el constructor). */
export const HERO_FORMS = {
  full_bleed: 'A full-width photo fills the whole first screen (BrandPhoto, treated by the direction) with a veil on the text side; the headline over it and ONE main action. The photo is the client\'s own.',
  side_photo: 'Two columns: headline, one short sentence and ONE main action on one side; ONE large picture (the client\'s photo or illustration) on the other. The picture is never smaller than the text block.',
  cutout_on_color: 'The product photo WITHOUT background, large, on a flat block of the brand primary color; headline beside or below it and ONE main action.',
  big_text: 'Typography is the hero: a very large headline (GiantHeadline when it is offered, capped so it fits the first screen height), a short line and ONE main action. No photo behind the headline.',
  intro: 'A short skippable intro (the Intro piece) reveals the brand, then the big-text hero. Only on the home page.',
  tool: 'The WORKING tool in the first screen: the real form (or the catalog search) with its labels, next to a short headline. Not a screenshot, not a mockup.',
  headline_with_offer: 'Headline on one side; on the other, what the business sells in 3-4 short lines taken from the request (nothing invented), then ONE main action.',
  // 6D-L2 (Taste Skill, archetypes mosaic/tiles, inline-media-sentence, index, quiet-column): ideas sin medidas de sus planos.
  photo_mosaic: 'A wall of the CLIENT\'s own photos in an irregular mosaic (some tiles larger, the right edge cropped by the screen) beside a short headline and ONE main action. Only the client\'s photos, never stock; tiles touch with no borders or captions.',
  sentence_strip: 'The headline is a full sentence that names what the business does; ONE wide photo of the client sits INSIDE the sentence as a strip between its words (a landscape view, taken so it survives a thin crop). Flat warm ground, ONE main action, no photo behind the text.',
  index_list: 'An index: what the business offers as a list, ONE item per line in big type with a short note, each line a link to its section. No hero photo; the list is the cover. ONE main action.',
  quiet_column: 'ONE narrow column of text on the left (headline, one short paragraph, ONE main action) and the right half left empty on purpose. Nothing spans the full width until the footer. No photo behind the text.',
  color_block: 'The headline inside one large block of the brand primary color (text on hsl(var(--brand-on-primary))) and ONE main action. No photo behind the block.',
};
export const HERO_FORM_IDS = Object.keys(HERO_FORMS);

/** Qué dibuja la miniatura de cada forma (reusa las portadas ya dibujadas en DirectionThumb). */
export const FORM_THUMB_LAYOUT = {
  full_bleed: 'bottom-left-shifted', side_photo: 'split-soft-media', cutout_on_color: 'center-scene', big_text: 'bottom-left-shifted',
  intro: 'center-scene', tool: 'grid-data', headline_with_offer: 'grid-data', color_block: 'color-block-uppercase',
  photo_mosaic: 'grid-data', sentence_strip: 'split-soft-media', index_list: 'grid-data', quiet_column: 'bottom-left-shifted',
};

const TEXT_FORMS = ['big_text', 'headline_with_offer', 'color_block'];
// 6D-L2: formas de texto nuevas; van al final para que la preferida de siempre siga primero.
const EXTRA_TEXT_FORMS = ['index_list', 'quiet_column'];
// Material mínimo de las formas nuevas con foto: mosaico = 4 fotos del cliente; frase con tira = 1 horizontal.
const MOSAIC_MIN = 4;
const HERO_MIN_WIDTH = 1600;
// Sin ancho conocido (fotos leídas de DESIGN.md) se da por buena; con ancho, horizontal y de 1600 px o más.
const landscape = (p) => !p.width || !p.height || (p.width >= HERO_MIN_WIDTH && p.width >= p.height * 1.1);
const transparentCapable = (p) => /\.(png|webp)(\?|$)/i.test(String(p.url ?? p.name ?? ''));

/**
 * @param {{ protagonist: string, functionKind?: string, kitPiece?: string|null, photos?: {url?:string,name?:string,width?:number,height?:number,roles?:string[]}[] }} ctx
 * @returns {string[]} formas permitidas, la preferida primero
 */
export function allowedHeroForms({ protagonist, functionKind, kitPiece, photos = [] }) {
  let list;
  switch (protagonist) {
    case 'client_photo':
      list = [
        ...(photos.some(landscape) ? ['full_bleed'] : []), ...(photos.length > 0 ? ['side_photo'] : []),
        ...(photos.length >= MOSAIC_MIN ? ['photo_mosaic'] : []), ...(photos.some(landscape) ? ['sentence_strip'] : []),
      ];
      break;
    case 'product': {
      // «Sin fondo» no se mide: cuenta una foto con papel «product» en PNG o WebP (los que admiten transparencia).
      const cutout = photos.some((p) => (p.roles ?? []).includes('product') && transparentCapable(p));
      list = [...(cutout ? ['cutout_on_color'] : []), ...(photos.length > 0 ? ['side_photo'] : []), ...(photos.length >= MOSAIC_MIN ? ['photo_mosaic'] : [])];
      break;
    }
    case 'illustration':
      list = ['side_photo'];
      break;
    case 'the_tool':
      // La herramienta funcionando: hoy Wyrd sabe construir el formulario y el catálogo, no otra cosa.
      list = ['lead_form', 'catalog'].includes(functionKind) ? ['tool'] : [];
      break;
    default:
      list = [];
  }
  if (list.length === 0) list = [...TEXT_FORMS, ...EXTRA_TEXT_FORMS];
  if (kitPiece === 'firma/Intro' && list.some((f) => TEXT_FORMS.includes(f))) list.push('intro');
  return [...new Set(list)];
}

/**
 * La forma de cada una de las dos propuestas. `picks` = lo que eligió la IA (puede ser basura). Una elección no permitida se cambia por la
 * permitida que NO tiene la otra propuesta; si las dos coinciden y hay otra permitida, la segunda toma otra.
 * @returns {{ forms: [string, string], changed: [boolean, boolean] }}
 */
export function chooseHeroForms(allowed, picks) {
  const ok = (f) => allowed.includes(f);
  const other = (f) => allowed.find((x) => x !== f);
  let [a, b] = [picks?.[0], picks?.[1]];
  const changed = [false, false];
  if (!ok(a) && !ok(b)) { a = allowed[0]; b = other(a) ?? a; changed[0] = changed[1] = true; }
  else if (!ok(a)) { a = other(b) ?? b; changed[0] = true; }
  else if (!ok(b)) { b = other(a) ?? a; changed[1] = true; }
  else if (a === b && other(a)) { b = other(a); changed[1] = true; }
  return { forms: [a, b], changed };
}

/** Al armar: la forma elegida si sigue permitida (cambiaron las fotos); si no, la permitida que no usa la otra propuesta (o la primera). */
export function resolveHeroForm(form, allowed, otherForm) {
  if (allowed.includes(form)) return form;
  return allowed.find((f) => f !== otherForm) ?? allowed[0];
}

export const heroFormLine = (form) => `- **Hero form:** ${form} — ${HERO_FORMS[form]}`;
export const parseHeroForm = (designMd) => {
  const f = /\*\*Hero form:\*\*\s*([a-z_]+)/.exec(String(designMd ?? ''))?.[1];
  return f && HERO_FORMS[f] ? f : null;
};
/** DESIGN.md con la línea «Hero form» cambiada por otra forma. */
export function setHeroForm(designMd, form) {
  return String(designMd).replace(/^- \*\*Hero form:\*\*.*$/m, heroFormLine(form));
}

/** Las formas permitidas para un proyecto ya armado, leídas de su DESIGN.md (sin anchos de foto: se da por buena la horizontal). */
export function allowedFromDesign(designMd) {
  const md = String(designMd ?? '');
  return allowedHeroForms({
    protagonist: /\*\*Hero protagonist:\*\*\s*([a-z_]+)/.exec(md)?.[1] ?? 'big_text',
    functionKind: /\*\*Business function:\*\*\s*([a-z_]+)/.exec(md)?.[1],
    kitPiece: declaredSignaturePiece(md),
    photos: parseClientPhotos(md),
  });
}

const firstSection = (src) => {
  const s = String(src ?? '');
  const m = /<section(?=[\s>])[\s\S]*?<\/section>/.exec(s);
  return (m ? m[0] : s).slice(0, 6000);
};

/**
 * Heurística: qué forma tiene una portada ya escrita. null = no se puede decir (nunca se trata como desajuste).
 * Es aproximada a propósito: cada desajuste queda en consola con la forma esperada y la detectada para medir las falsas detecciones.
 */
export function detectHeroForm(src) {
  const s = firstSection(src);
  if (!s.trim()) return null;
  const hasPic = /<BrandPhoto\b|<img\b|<video\b/.test(s);
  const picCount = (s.match(/<BrandPhoto\b|<img\b/g) ?? []).length;
  const bleed = /absolute[^"'`]*inset-0|inset-0[^"'`]*absolute/.test(s);
  const twoCols = /grid-cols-(2|12)|md:grid-cols-|lg:grid-cols-|md:flex-row|lg:flex-row/.test(s);
  // Un bloque (div/section) con el color principal de fondo; un botón con bg-primary no cuenta.
  const primaryBg = /<(section|div)\b[^>]*className=\{?["'`][^"'`]*\bbg-(primary|\[hsl\(var\(--(brand-)?primary\)\)\])/.test(s);
  if (/<Intro\b|kits\/firma\/Intro/.test(src ?? '')) return 'intro';
  if (/<form[\s>]|<input\b|<(Reserva|Contact|Lead|Search)[A-Za-z]*Form\b|<SearchBar\b/.test(s)) return 'tool';
  if (picCount >= MOSAIC_MIN && !bleed) return 'photo_mosaic';
  if (hasPic && bleed) return 'full_bleed';
  if (hasPic && primaryBg && /object-contain/.test(s)) return 'cutout_on_color';
  if (hasPic && twoCols) return 'side_photo';
  if (picCount === 1 && /<h1\b[^>]*>[\s\S]*?<(BrandPhoto|img)\b[\s\S]*?<\/h1>/.test(s)) return 'sentence_strip';
  if (!hasPic && primaryBg) return 'color_block';
  if (!hasPic && twoCols && /<(ul|li)\b/.test(s)) return 'headline_with_offer';
  if (!hasPic && !twoCols && (s.match(/<li\b/g) ?? []).length >= 3) return 'index_list';
  if (!hasPic && !twoCols && /\bmax-w-(xs|sm|md|prose)\b/.test(s) && !/GiantHeadline/.test(s)) return 'quiet_column';
  if (!hasPic) return 'big_text';
  return null;
}
