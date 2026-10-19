/**
 * Cola de preguntas del chat (2026-10-18, Samuel): la tarjeta puede traer 2 o
 * más preguntas en el texto (sin botón; lo de base de datos sigue su flujo con
 * botón). El usuario contesta; aquí se lee, SIN IA, a cuál contestó y con qué;
 * Wyrd actúa y el siguiente mensaje trae lo que hizo + las que quedan en cola.
 * Una pregunta sale de la cola cuando se contesta (sí o no).
 *
 * @typedef {{ id: string, text: string, action: string, short: string }} Question
 */

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[¡!¿?"«»]/g, ' ').replace(/\s+/g, ' ').trim();

// Palabras con las que el usuario nombra cada pregunta.
const CUES = {
  cart: /\b(carrito|cart|pedidos?|whats\s?app)\b/,
  descriptions: /\b(descripcion\w*|descriptions?)\b/,
  pages: /\b(paginas?|pages?)\b/,
};
// Las preguntas de "intentar otra vez esta página" llevan sus archivos en el id (`pages:src/pages/Guias.tsx,…`).
const cueOf = (q) => CUES[q.id] ?? (String(q.id).startsWith('pages:') ? CUES.pages : undefined);
const ALL_RE = /\b(las dos|los dos|ambas|ambos|todas|todos|las 2|los 2|both|all|a todo)\b/;
const NONE_RE = /\b(ninguna|ninguno|neither|none)\b/;
const NUMBER = [/\b(1|primer[ao]?|first)\b/, /\b(2|segund[ao]|second)\b/, /\b(3|tercer[ao]?|third)\b/];
// Lo que queda de un mensaje que SÓLO contesta ("no al carrito, gracias"): nada.
const FILLER_RE = /\b(y|pero|and|but|a|al|el|la|las|los|lo|de|del|con|the|to|gracias|thanks|tambien|too|por|favor|para|mis|my|productos|products|eso|esa|ese|that|it|me|te)\b/g;
const NEG_RE = /(^|\s)(no|nop|nel|mejor no|ahorita no|despues|luego|no gracias|not now|nope|later)(\s|$)/;
const YES_RE = /(^|\s)(si|claro|dale|va|ok|okay|sale|por favor|porfa|yes|sure|please|adelante|hazlo|hazla|hazlas|quiero|agrega\w*|escribe\w*|ponl[oa]s?|de acuerdo)(\s|$)/;

/** El texto de las preguntas para el final del mensaje: una sola tal cual; varias numeradas. */
export function questionsText(questions) {
  const qs = questions ?? [];
  if (qs.length <= 1) return qs[0]?.text ?? '';
  return qs.map((q, i) => `${i + 1}) ${q.text}`).join(' ');
}

/**
 * A qué preguntas contesta el mensaje y con qué.
 * - `answers`: [{ id, yes }] de las preguntas que el mensaje contesta.
 * - `ambiguous`: un "sí"/"no" sin decir a cuál, con 2 o más abiertas.
 * - `onlyAnswers`: el mensaje no pide nada más (para contestar sin IA).
 * @param {string} message
 * @param {Question[]} questions
 */
export function resolveAnswers(message, questions) {
  const qs = questions ?? [];
  const out = { answers: [], ambiguous: false, onlyAnswers: false };
  if (qs.length === 0) return out;
  const m = norm(message);
  const found = new Map();
  let carried = null; // polaridad dicha antes de nombrar la pregunta ("sí, el carrito")
  let bare = null;
  for (const clause of m.split(/[,;.:]|\s(?:y|pero|and|but)\s/).map((c) => c.trim()).filter(Boolean)) {
    const pol = NEG_RE.test(` ${clause} `) ? false : YES_RE.test(` ${clause} `) ? true : null;
    const targets = ALL_RE.test(clause) || NONE_RE.test(clause)
      ? qs
      : qs.filter((q, i) => cueOf(q)?.test(clause) || NUMBER[i]?.test(clause));
    if (targets.length === 0) {
      if (pol !== null) { carried = pol; bare = bare ?? pol; }
      continue;
    }
    const yes = NONE_RE.test(clause) ? false : pol ?? carried ?? true;
    for (const q of targets) found.set(q.id, yes);
  }
  if (found.size > 0) {
    out.answers = qs.filter((q) => found.has(q.id)).map((q) => ({ id: q.id, yes: found.get(q.id) }));
  } else if (bare !== null) {
    if (qs.length === 1) out.answers = [{ id: qs[0].id, yes: bare }];
    else out.ambiguous = true;
  }
  // Sólo respuestas: quitando las palabras de contestar, no queda nada.
  const strip = (t, re) => t.replace(new RegExp(re.source, 'g'), ' ');
  const rest = [ALL_RE, NONE_RE, ...NUMBER, ...Object.values(CUES), NEG_RE, YES_RE, NEG_RE, YES_RE, FILLER_RE]
    .reduce(strip, ` ${m.replace(/[,;.:]/g, ' ')} `).trim();
  out.onlyAnswers = (out.answers.length > 0 || out.ambiguous) && rest === '';
  return out;
}

/** La cola que sigue: las abiertas sin contestar + las nuevas (sin repetir). */
export function nextQueue(open, answeredIds, fresh) {
  const answered = new Set(answeredIds ?? []);
  const kept = (open ?? []).filter((q) => !answered.has(q.id));
  for (const q of fresh ?? []) if (!kept.some((k) => k.id === q.id)) kept.push(q);
  return kept;
}
