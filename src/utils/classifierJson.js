/**
 * Lectura tolerante de la respuesta del clasificador (2026-10-16, Raw Paw
 * dcbe7f7d). Un pedido grande hizo que la respuesta se cortara al tope de
 * tokens a media lista de `affected_files`: sin el cierre del bloque ```json ni
 * de las llaves, JSON.parse no podía leerla y se perdía TODA la clasificación
 * (tipo, riesgo, recetas). Ahora: JSON completo si se puede; si no, se rescatan
 * los campos que sí llegaron completos.
 */

function extractJson(text) {
  // 1. Bloque ```json … ``` cerrado.
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  // 2. Las llaves de afuera.
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) return text.slice(start, end + 1);
  return '{}';
}

const str = (text, key) => {
  const m = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`).exec(text);
  return m ? m[1] : undefined;
};
const bool = (text, key) => {
  const m = new RegExp(`"${key}"\\s*:\\s*(true|false)`).exec(text);
  return m ? m[1] === 'true' : undefined;
};
/** Arreglo de cadenas sólo si llegó COMPLETO (con su "]"). */
const strArray = (text, key) => {
  const m = new RegExp(`"${key}"\\s*:\\s*\\[([^\\]]*)\\]`).exec(text);
  if (!m) return undefined;
  return [...m[1].matchAll(/"((?:\\.|[^"\\])*)"/g)].map((x) => x[1]);
};

/**
 * @param {string} text respuesta cruda del modelo
 * @returns {Record<string, unknown>} el objeto (completo o rescatado); `{}` si no hay nada
 */
export function parseClassifierJson(text) {
  const raw = String(text ?? '');
  try {
    const parsed = JSON.parse(extractJson(raw));
    if (parsed && typeof parsed === 'object' && parsed.type) return parsed;
  } catch { /* cortada: se rescata abajo */ }
  const out = {};
  for (const k of ['type', 'risk', 'reasoning', 'status_line', 'domain', 'server_reason']) {
    const v = str(raw, k);
    if (v !== undefined) out[k] = v;
  }
  for (const k of ['needs_new_files', 'needs_server']) {
    const v = bool(raw, k);
    if (v !== undefined) out[k] = v;
  }
  for (const k of ['affected_files', 'requiredPatternIds']) {
    const v = strArray(raw, k);
    if (v !== undefined) out[k] = v;
  }
  if (Object.keys(out).length > 0) out.salvaged = true;
  return out;
}
