/**
 * Las 5 opciones de dirección que ve el usuario (2026-10-14, Fase 1 · bloque 2b;
 * ajustes del check de Parkeame, 2026-10-15).
 *
 * El brief trae una parte neutral (marca, frase, colores de marca, datos,
 * fotos) y 2 bloques de dirección (id, pareja de letras, porqué, neutros).
 * Aquí se arman las 5 opciones con su paleta FINAL: la miniatura y el sitio
 * usan exactamente la misma, así que elegir no vuelve a llamar a la IA.
 *
 *  - Encaje primero, distinción después. La 1.ª recomendada encaja con TODO lo
 *    que se sabe (precio del usuario, carácter calmado/enérgico que dedujo la
 *    IA). La 2.ª encaja con AL MENOS uno de los dos y difiere en ≥2 de 4 rasgos
 *    (TRAITS). Si ninguna cumple, entra la más distinta (6D-4a: siempre 2). La 2.ª que no propuso
 *    la IA lleva la frase fija de su dirección (`why: null`), nunca un porqué
 *    inventado.
 *  - Fondo: sólo cuenta si el PEDIDO lo dice ("estilo oscuro", "fondo blanco");
 *    los colores de marca no dicen nada del fondo. Oscuro pedido → todas las
 *    direcciones con neutros oscuros. Claro pedido → la cinematográfica no va
 *    al frente; sigue en "ver otras" con `darkNote`.
 *  - Los colores de la marca (principal/acento) no cambian nunca; los neutros
 *    sí. El contraste lo resuelve ensureContrast.
 *  - Sin brief: las 5, sin recomendada, con colores provisionales.
 */
import { DIRECTIONS, CURRENT_VERSION, TRAITS, FITS_PRICE } from '../services/design/directions.js';
import { ensureContrast, hslLuminance } from './directionTheme.js';
import { hexToHsl } from './brandSheet.js';

export const DIRECTION_IDS = Object.keys(DIRECTIONS);

/** Material fuerte = 2+ fotos con papel «product», o 1+ ilustración/estampado del cliente (6D-5). */
export const hasStrongMaterial = (photos) =>
  (photos ?? []).filter((p) => (p.roles ?? []).includes('product')).length >= 2 ||
  (photos ?? []).some((p) => (p.roles ?? []).includes('illustration'));

/** 6D-4c-2a: fondo claro u oscuro del color «background» de la ficha de marca (null si no hay). */
export function brandBackgroundOf(sheet) {
  const hex = sheet?.colors?.find((c) => c.role === 'background')?.hex;
  const hsl = hex ? hexToHsl(hex) : null;
  return hsl ? (hslLuminance(hsl) > 0.4 ? 'light' : 'dark') : null;
}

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
const isLight = (hsl) => hslLuminance(hsl) > 0.4;

/** Neutros fijos de una dirección, teñidos con el tono del color principal. `dark` fuerza fondo oscuro. */
export function directionNeutrals(id, primaryHsl, dark = TRAITS[id]?.dark) {
  const h = hueOf(primaryHsl);
  if (dark) return { bg: `${h} 30% 7%`, fg: `${h} 12% 94%`, muted: `${h} 8% 64%` };
  if (id === 'soft-organic') return { bg: `${h} 35% 95%`, fg: `${h} 25% 14%`, muted: `${h} 10% 38%` };
  // Hecha a mano: el fondo es un tinte SATURADO del color de la marca, nunca crema.
  if (id === 'handmade-tender') return { bg: `${h} 45% 90%`, fg: `${h} 35% 14%`, muted: `${h} 15% 36%` };
  if (id === 'warm-institutional') return { bg: `${h} 12% 99%`, fg: `${h} 25% 14%`, muted: `${h} 10% 40%` };
  if (id === 'minimal-swiss') return { bg: '0 0% 100%', fg: `${h} 10% 9%`, muted: `${h} 5% 40%` };
  return { bg: `${h} 15% 97%`, fg: `${h} 15% 9%`, muted: `${h} 8% 38%` };
}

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
    out.push({ id: d.id, fontPair: Number.isInteger(Number(d.font_pair)) && Number(d.font_pair) >= 0 && Number(d.font_pair) < DIRECTIONS[d.id].versions[CURRENT_VERSION].fonts.length ? Number(d.font_pair) : 0, why, neutrals, heroForm: typeof d.hero_form === 'string' ? d.hero_form.trim() : null });
  }
  return out;
}

/**
 * @param {{
 *   palette: {var:string,hsl:string}[] | null,
 *   aiDirections?: any[],
 *   hints?: any,
 *   energy?: 'calm'|'loud',
 *   background?: 'light'|'dark'|'none',
 *   strongMaterial?: boolean,   // 2+ fotos de producto del cliente: abre las direcciones que viven de su material
 *   brandBackground?: 'light'|'dark'|null,   // color de fondo de la ficha de marca, si la hay
 * }} input
 * @returns {Array<object>} 5 opciones; las recomendadas primero (1 o 2; 0 sin brief).
 */
export function buildDirectionOptions({ palette, aiDirections = [], hints = {}, energy, background, brandBackground = null, strongMaterial = false }) {
  const base = palette ?? null;
  const provisionalColors = !base && !hints.pinnedPrimaryHsl;
  const primary = colorOf(base, '--brand-primary') ?? hints.pinnedPrimaryHsl ?? '220 12% 22%';
  const accent = colorOf(base, '--brand-accent') ?? hints.pinnedAccentHsl ?? primary;
  // 6D-4c-2a: el fondo lo decide el pedido; si no dice nada, el fondo de la marca; la dirección es solo el último recurso (TRAITS.dark).
  const wantsLight = background === 'light' || (background !== 'dark' && brandBackground === 'light');
  const wantsDark = background === 'dark' || (background !== 'light' && brandBackground === 'dark');
  const noMaterial = hints.positioning?.hasMaterial === false;
  // Sin material ni plan B, la dirección no se ofrece (hoy todas tienen plan B).
  // 6D-4c-2d: una dirección que vive del material del cliente (Callejera) solo se ofrece si hay material fuerte.
  const offerable = DIRECTION_IDS.filter((id) => {
    const a = DIRECTIONS[id].versions[CURRENT_VERSION].assets;
    return (!noMaterial || a.planB) && (!a.requiresStrongMaterial || strongMaterial);
  });

  const ai = cleanAiDirections(aiDirections).filter((d) => offerable.includes(d.id));
  const aiById = new Map(ai.map((d, i) => [d.id, { ...d, rank: i }]));

  // ---- encaje: cada criterio conocido es una condición
  const price = hints.positioning?.price;
  const blocked = (id) => wantsLight && TRAITS[id].dark;
  const priceChecks = (id) => (price ? [FITS_PRICE[id].includes(price)] : []);
  const energyChecks = (id) => (energy === 'calm' ? [!TRAITS[id].loud] : energy === 'loud' ? [TRAITS[id].loud] : []);
  const checks = (id) => [...priceChecks(id), ...energyChecks(id)];
  // R8a (2026-10-28): el precio mueve el tono pero no elige la dirección: lo que la IA propone sólo se descarta por energía o fondo.
  const fitsEnergy = (id) => !blocked(id) && energyChecks(id).every(Boolean);
  const fitsAll = (id) => !blocked(id) && checks(id).every(Boolean);
  const fitsSome = (id) => !blocked(id) && (checks(id).length === 0 || checks(id).some(Boolean));

  let rec = [];
  if (ai.length > 0) {
    const firstAi = ai.find((d) => fitsEnergy(d.id));
    const firstId = firstAi?.id ?? offerable.find(fitsAll) ?? offerable.find(fitsEnergy) ?? ai.find((d) => !blocked(d.id))?.id;
    if (firstId) {
      rec = [{ id: firstId, why: aiById.get(firstId)?.why ?? null }];
      const secondAi = ai.find((d) => d.id !== firstId && fitsSome(d.id) && distinctEnough(firstId, d.id));
      const secondId = secondAi?.id ?? offerable
        .filter((id) => id !== firstId && fitsSome(id) && distinctEnough(firstId, id))
        .sort((a, b) => (checks(b).filter(Boolean).length - checks(a).filter(Boolean).length)
          || (traitDistance(firstId, b) - traitDistance(firstId, a)))[0];
      if (secondId) rec.push({ id: secondId, why: secondAi?.why ?? null });
      // 6D-4a (2026-10-28): siempre 2 propuestas. Si ninguna otra encajaba y era distinta, entra la más distinta que no esté bloqueada por el fondo.
      if (rec.length === 1) {
        const fill = offerable
          .filter((id) => id !== firstId && !blocked(id))
          .sort((a, b) => (traitDistance(firstId, b) - traitDistance(firstId, a)) || (checks(b).filter(Boolean).length - checks(a).filter(Boolean).length))[0];
        if (fill) rec.push({ id: fill, why: ai.find((d) => d.id === fill)?.why ?? null });
      }
    }
  }
  const recIds = rec.map((r) => r.id);
  const order = [...recIds, ...offerable.filter((id) => !recIds.includes(id))];

  return order.map((id) => {
    const block = aiById.get(id);
    const darkDir = TRAITS[id].dark;
    // Fondo que tendrá esta opción: el pedido manda; si no dice nada, la dirección.
    const dark = wantsDark || darkDir;
    const fitsBg = (n) => n && isLight(n.bg) !== dark;
    let neutrals;
    if (fitsBg(block?.neutrals)) {
      neutrals = block.neutrals;
    } else if (block?.rank === 0 && base) {
      const n = { bg: colorOf(base, '--brand-bg'), fg: colorOf(base, '--brand-fg'), muted: colorOf(base, '--brand-muted') };
      neutrals = fitsBg(n) ? n : directionNeutrals(id, primary, dark);
    } else {
      neutrals = directionNeutrals(id, primary, dark);
    }
    const c = ensureContrast([
      { var: '--brand-bg', hsl: neutrals.bg },
      { var: '--brand-fg', hsl: neutrals.fg },
      { var: '--brand-primary', hsl: primary },
      { var: '--brand-accent', hsl: accent },
      { var: '--brand-muted', hsl: neutrals.muted },
    ]);
    const r = rec.find((x) => x.id === id);
    return {
      id,
      version: CURRENT_VERSION,
      fontPair: block?.fontPair ?? 0,
      recommended: !!r,
      // Sólo el porqué que escribió la IA para ESTA dirección; si no, frase fija en la UI.
      why: r ? r.why : null,
      // 6D-4b: la forma de portada que eligió la IA para esta dirección (propose la contrasta con las permitidas y fija `heroForm`).
      aiHeroForm: block?.heroForm ?? null,
      palette: c.palette,
      onPrimary: c.onPrimary,
      onAccent: c.onAccent,
      primaryOnBg: c.primaryOnBg,
      accentOnBg: c.accentOnBg,
      colorNotes: c.notes,
      // Pediste fondo claro y esta dirección es oscura.
      darkNote: wantsLight && darkDir,
      provisionalColors,
    };
  });
}
