/**
 * Plan ilegible o sin respuesta del Architect (2026-10-16). Reemplaza al carril
 * viejo (runHeavyLane), que construía en una sola llamada, sin plan ni guards,
 * cada vez que el plan llegaba vacío.
 *
 * - 'unreadable' (la IA respondió, el plan no se pudo leer): UN reintento con
 *   la nota de abajo; si vuelve a fallar, mensaje en el chat.
 * - 'api' (la IA no respondió): mensaje en el chat, sin reintento aquí (los
 *   reintentos de la llamada viven en la capa de red).
 *
 * Las marcas van al `prompt` de forge_intent_log, mismo patrón que
 * [PLAN_REPAIRED:...], para medir con qué frecuencia pasa.
 */

/** Nota para el único reintento: qué no se pudo leer y qué forma se espera. */
export function planUnreadableNote(reason) {
  const why = String(reason ?? '').slice(0, 300) || 'no usable steps';
  return (
    `YOUR PREVIOUS RESPONSE COULD NOT BE USED AS A PLAN (${why}).\n` +
    'Respond ONLY with the JSON object {"deletion_targets": [...], "steps": [...], "objects": [...]} ' +
    'with at least one step: no prose before or after it, no trailing commas, every string closed.'
  );
}

/** `[PLAN_UNREADABLE:recovered]` si el reintento sirvió, `:failed` si no; '' si no pasó. */
export function planUnreadableTelemetry(happened, recovered) {
  if (!happened) return '';
  return `[PLAN_UNREADABLE:${recovered ? 'recovered' : 'failed'}]`;
}

/** `[ARCHITECT_UNAVAILABLE:<motivo>]` cuando la IA no respondió al planear. */
export function architectUnavailableTelemetry(reason) {
  const clean = String(reason ?? 'unknown').replace(/[\[\]\s]+/g, '_').slice(0, 60);
  return `[ARCHITECT_UNAVAILABLE:${clean}]`;
}

/** Códigos de error que el chat traduce a un mensaje propio. */
export const PLAN_ERROR = Object.freeze({
  UNREADABLE: 'PLAN_UNREADABLE',
  UNAVAILABLE: 'ARCHITECT_UNAVAILABLE',
});
