/**
 * Recetas obligatorias (2026-10-15, tras el check de Parkeame c3eb58e4).
 *
 * Dos veces el mismo síntoma rompió algo: el clasificador (IA, no siempre da
 * lo mismo) no pidió la receta de formularios → formularios falsos; no pidió
 * la de movimiento → una película con mecánica inventada. Regla general:
 *  - cada dirección declara en el catálogo sus recetas obligatorias;
 *  - cada tipo de sección que el PEDIDO nombra declara las suyas;
 *  - el clasificador sólo AGREGA recetas: nunca puede quitar una obligatoria.
 * Todo es determinista: el mismo pedido y el mismo DESIGN.md dan siempre las
 * mismas recetas obligatorias.
 */
import { parseArtDirection } from './directionTheme.js';
import { formDestinationOf } from './formDestination.js';

/** Tipos de sección que el pedido puede nombrar, con sus recetas. */
export const SECTION_RECIPES = [
  {
    id: 'form',
    // 2026-10-16 (Pan de Casa): "contacto" a secas ya NO es un formulario (era
    // una base de datos entera para una sección de teléfono y correo). Sólo
    // cuando el pedido pide el formulario ("formulario de contacto", "contact form").
    match: /\b(formularios?|forms?|lista de espera|waitlist|suscr[ií]b\w*|newsletter|reserv(a|ar|aciones?)|cotiza\w*|inscr[ií]b\w*|registr(o|ate|arse)|con correo|sign ?up)\b/i,
    recipes: ['nebu-public-form-safe', 'nebu-public-form-function', 'rhf-zod-validation'],
  },
];

const BOOKING_REQUEST = /\b(agenda(r)? (de )?(una |las )?llamadas?|agendar (una )?(cita|llamada)|book (a |an )?(call|appointment)|schedule (a |an )?(call|appointment)|call booking)\b/i;

/**
 * @param {{ request: string, designMd?: string }} input
 * @returns {{ ids: string[], reasons: Record<string, string> }}
 */
export function requiredRecipes({ request, designMd }) {
  const ids = [];
  const reasons = {};
  const add = (id, why) => { if (!ids.includes(id)) { ids.push(id); reasons[id] = why; } };
  const d = parseArtDirection(designMd ?? '');
  for (const id of d?.spec.recipes ?? []) add(id, `dirección ${d.id}`);
  // Conectores bloque 4: agendar llamadas (o subir archivos) lo hace el Google del dueño por Wyrd: sin base ni recetas de formulario con base.
  if (BOOKING_REQUEST.test(request ?? '')) { add('nebu-google-booking', 'agenda de llamadas con Google'); return { ids, reasons }; }
  // Bloque 3: formulario por correo o WhatsApp = sin recetas de base; con su propia receta de envío.
  const dest = formDestinationOf(designMd);
  if (dest === 'email' || dest === 'whatsapp') {
    if (SECTION_RECIPES[0].match.test(request ?? '')) add(dest === 'email' ? 'nebu-form-to-email' : 'nebu-form-to-whatsapp', `destino del formulario: ${dest}`);
    return { ids, reasons };
  }
  for (const s of SECTION_RECIPES) {
    if (s.match.test(request ?? '')) s.recipes.forEach((id) => add(id, `sección ${s.id}`));
  }
  return { ids, reasons };
}

/** Obligatorias primero; el clasificador sólo agrega. */
export function mergeRecipes(required, classifier) {
  return [...required, ...(classifier ?? []).filter((id) => !required.includes(id))];
}

/** El pedido nombra un formulario y el plan no guarda nada → nota para UN reintento del plan. */
export function formsWithoutStorage(request, steps) {
  if (!SECTION_RECIPES[0].match.test(request ?? '')) return null;
  const stores = (steps ?? []).some((s) => /^supabase\/(migrations|functions)\//.test(String(s.file_path ?? '')));
  if (stores) return null;
  return 'The request has a FORM (waitlist / contact / sign-up / booking). Your plan writes no migration: the form would only ' +
    'pretend to send. Add the migration that creates its table with the public-form-safe policies (nebu-public-form-safe) ' +
    'and make the form insert into it. Never fake a submit with setTimeout.';
}
