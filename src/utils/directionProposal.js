/**
 * Las 5 opciones de dirección que ve el usuario (2026-10-14, Fase 1 · bloque 2b).
 *
 * El brief trae una parte neutral (marca, frase, colores de marca, datos,
 * fotos) y 2 bloques de dirección (id, pareja de letras, porqué, neutros).
 * Aquí se arman las 5 opciones con su paleta FINAL: la miniatura y el sitio
 * usan exactamente la misma, así que elegir no vuelve a llamar a la IA.
 *
 *  - El ENCAJE va primero y la distinción después (Samuel, 2026-10-15): una
 *    dirección encaja si no contradice el precio que dio el usuario ni el
 *    carácter (calmado/enérgico) que la IA dedujo del pedido. La segunda
 *    recomendada tiene que encajar Y diferir en ≥2 de 4 rasgos (TRAITS); si la
 *    de la IA no cumple, se busca otra que sí (con la frase fija de su
 *    dirección, `why: null`, nunca un porqué inventado). Si ninguna cumple las
 *    dos cosas, se recomienda UNA sola y las otras 4 van a "ver otras".
 *  - Fondo claro elegido A PROPÓSITO (paleta completa tocada en el paso 3): la
 *    cinematográfica no va al frente; sigue en "otras 3" con sus neutros
 *    oscuros y `darkNote` ("tus colores sobre fondo oscuro").
 *  - Los colores de la marca (principal/acento) no cambian nunca; los neutros
 *    sí (cinematográfica = oscuros). El contraste lo resuelve ensureContrast.
 *  - Sin brief: las 5, sin recomendada, con colores provisionales.
 */
import { DIRECTIONS, CURRENT_VERSION, TRAITS, FITS_PRICE } from '../services/design/directions.js';
import { ensureContrast, hslLuminance } from './directionTheme.js';

export const DIRECTION_IDS = Object.keys(DIRECTIONS);

/** Cuántos de los 4 rasgos fuertes separan dos direcciones. */
export function traitDistance(a, b) {
  const x = TRAITS[a], y = TRAITS[b];
  if (!x || !y) return 0;
  return ['dark', 'serif', 'rounded', 'loud'].filter((k) => x[k] !== y[k]).length;
}

export const distinctEnough = (a, b) => traitDistance(a, b) >= 2;

const colorOf = (palette, v) => palette?.find((c) => c.var === v)?.hsl;
const hueOf = (hsl) => Math.round(Number(String(hsl ?? '').match(/-?[\d.]+/)?.[0] ?? 0));
const HSL_RE = /^-?[\d.]+\s+[\d.]+%\s+[\d.]+%$/;

/** Neutros fijos de una dirección, teñidos con el tono del color principal. */
export function directionNeutrals(id, primaryHsl) {
  const h = hueOf(primaryHsl);
  if (TRAITS[id]?.dark) return { bg: `${h} 30% 7%`, fg: `${h} 12% 94%`, muted: `${h} 8% 64%` };
  if (id === 'soft-organic') return { bg: `${h} 35% 95%`, fg: `${h} 25% 14%`, muted: `${h} 10% 38%` };
  if (id === 'minimal-swiss') return { bg: '0 0% 100%', fg: `${h} 10% 9%`, muted: `${h} 5% 40%` };
  return { bg: `${h} 15% 97%`, fg: `${h} 15% 9%`, muted: `${h} 8% 38%` };
}

const isLight = (hsl) => hslLuminance(hsl) > 0.4;

function cleanAiDirections(aiDirections) {
  const seen = new Set();
  const out = [];
  for (const d of Array.isArray(aiDirections) ? aiDirections : []) {
    if (!d || !DIRECTIONS[d.id] || seen.has(d.id)) continue;
    seen.add(d.id);
    const n = d.neutrals ?? {};
    const neutrals = [n.bg, n.fg, n.muted].every((x) => typeof x === 'string' && HSL_RE.test(x.trim()))
      ? { bg: n.bg.trim(), fg: n.fg.trim(), muted: n.muted.trim() } : null;
    const why = typeof d.why === 'string' && d.why.trim().length > 0 ? d.why.trim().slice(0, 220) : null;
    out.push({ id: d.id, fontPair: d.font_pair === 1 || d.font_pair === '1' ? 1 : 0, why, neutrals });
  }
  return out;
}

/**
 * @param {{ palette: {var:string,hsl:string}[] | null, aiDirections?: any[], hints?: any, energy?: 'calm'|'loud' }} input
 * @returns {Array<object>} 5 opciones; las recomendadas primero (1 o 2; 0 sin brief).
 */
export function buildDirectionOptions({ palette, aiDirections = [], hints = {}, energy }) {
  const pinned = Array.isArray(hints.pinnedPalette) && hints.pinnedPalette.length === 5 ? hints.pinnedPalette : null;
  const base = pinned ?? palette ?? null;
  const provisionalColors = !base && !hints.pinnedPrimaryHsl;
  const primary = colorOf(base, '--brand-primary') ?? hints.pinnedPrimaryHsl ?? '220 12% 22%';
  const accent = colorOf(base, '--brand-accent') ?? primary;
  const explicitLight = !!(pinned && hints.paletteExplicit && isLight(colorOf(pinned, '--brand-bg')));
  const noMaterial = hints.positioning?.hasMaterial === false;
  // Sin material ni plan B, la dirección no se ofrece (hoy todas tienen plan B).
  const offerable = DIRECTION_IDS.filter((id) => !noMaterial || DIRECTIONS[id].versions[CURRENT_VERSION].assets.planB);

  const ai = cleanAiDirections(aiDirections).filter((d) => offerable.includes(d.id));
  const aiById = new Map(ai.map((d, i) => [d.id, { ...d, rank: i }]));

  // ---- recomendadas: encaje primero, distinción después
  const price = hints.positioning?.price;
  const fits = (id) =>
    !(explicitLight && TRAITS[id].dark) &&
    (!price || FITS_PRICE[id].includes(price)) &&
    (energy !== 'calm' || !TRAITS[id].loud) &&
    (energy !== 'loud' || TRAITS[id].loud);
  let rec = [];
  if (ai.length > 0) {
    // 1.ª: la primera de la IA que encaja; si ninguna, la primera que encaje del catálogo.
    const firstAi = ai.find((d) => fits(d.id));
    const first = firstAi ? { id: firstAi.id, why: firstAi.why } : (() => {
      const id = offerable.find(fits);
      return id ? { id, why: null } : null;
    })();
    if (first) {
      rec = [first];
      // 2.ª: la siguiente de la IA que encaja y es distinta; si no, la más distinta que encaje.
      const secondAi = ai.find((d) => d.id !== first.id && fits(d.id) && distinctEnough(first.id, d.id));
      const secondId = secondAi?.id ?? offerable
        .filter((id) => id !== first.id && fits(id) && distinctEnough(first.id, id))
        .sort((a, b) => traitDistance(first.id, b) - traitDistance(first.id, a))[0];
      if (secondId) rec.push({ id: secondId, why: secondAi?.why ?? null });
    }
  }
  const recIds = rec.map((r) => r.id);
  const order = [...recIds, ...offerable.filter((id) => !recIds.includes(id))];

  return order.map((id) => {
    const block = aiById.get(id);
    const darkDir = TRAITS[id].dark;
    let neutrals;
    let darkNote = false;
    if (pinned) {
      neutrals = { bg: colorOf(pinned, '--brand-bg'), fg: colorOf(pinned, '--brand-fg'), muted: colorOf(pinned, '--brand-muted') };
      if (darkDir && isLight(neutrals.bg)) { neutrals = directionNeutrals(id, primary); darkNote = true; }
    } else if (block?.neutrals && (!darkDir || !isLight(block.neutrals.bg))) {
      neutrals = block.neutrals;
    } else if (block?.rank === 0 && palette && (!darkDir || !isLight(colorOf(palette, '--brand-bg')))) {
      // La paleta del brief se escribió para su primera dirección.
      neutrals = { bg: colorOf(palette, '--brand-bg'), fg: colorOf(palette, '--brand-fg'), muted: colorOf(palette, '--brand-muted') };
    } else {
      neutrals = directionNeutrals(id, primary);
    }
    const draft = [
      { var: '--brand-bg', hsl: neutrals.bg },
      { var: '--brand-fg', hsl: neutrals.fg },
      { var: '--brand-primary', hsl: primary },
      { var: '--brand-accent', hsl: accent },
      { var: '--brand-muted', hsl: neutrals.muted },
    ];
    const c = ensureContrast(draft);
    const r = rec.find((x) => x.id === id);
    return {
      id,
      version: CURRENT_VERSION,
      fontPair: block?.fontPair ?? 0,
      recommended: !!r,
      // Sólo el porqué que escribió la IA para ESTA dirección; si no, frase fija en la UI.
      why: r ? r.why : null,
      palette: c.palette,
      onPrimary: c.onPrimary,
      onAccent: c.onAccent,
      primaryOnBg: c.primaryOnBg,
      accentOnBg: c.accentOnBg,
      colorNotes: c.notes,
      darkNote,
      provisionalColors,
    };
  });
}
