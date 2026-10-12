/**
 * planSalvage — el FUSIBLE del plan sin tope (2026-10-12). Sin modelo, sin red.
 *
 * Desde que el plan no tiene tope de pasos, el único límite que queda es el
 * largo de la respuesta del Architect. Si un proyecto enorme lo agota, el JSON
 * llega cortado a la mitad y JSON.parse falla: antes eso dejaba el pedido sin
 * plan. Aquí se rescatan los pasos que SÍ llegaron completos; lo que el plan
 * cortado nombraba y nadie creó lo construye después missingModules.js.
 *
 * Plain JS para `node --test`. Tipado en planSalvage.d.ts.
 */

/**
 * Objetos completos del primer array de steps de un texto JSON cortado.
 * Lee carácter a carácter respetando strings y escapes; un objeto a medias al
 * final se descarta. Cada objeto se parsea por separado: uno ilegible no tira
 * a los demás.
 *
 * @param {string} text
 * @returns {object[]}
 */
export function salvageSteps(text) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const key = text.indexOf('"steps"');
  const start = text.indexOf('[', key >= 0 ? key : 0);
  if (start < 0) return [];

  const out = [];
  let depth = 0;
  let objStart = -1;
  let inString = false;
  let escaped = false;
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart >= 0) {
        try {
          const step = JSON.parse(text.slice(objStart, i + 1));
          if (step && typeof step === 'object' && !Array.isArray(step)) out.push(step);
        } catch {
          // objeto ilegible: se salta, los demás siguen
        }
        objStart = -1;
      }
    } else if (ch === ']' && depth === 0) break;
  }
  return out;
}

/** ' [PLAN_TRUNCATED:N]' — N pasos rescatados; '' si la respuesta no se cortó. */
export function planTruncatedTelemetry(truncated, keptCount) {
  if (!truncated) return '';
  const n = Number(keptCount);
  return ` [PLAN_TRUNCATED:${Number.isFinite(n) ? Math.floor(n) : 0}]`;
}
