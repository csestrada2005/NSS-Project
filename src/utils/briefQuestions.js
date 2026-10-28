// 6D-2 (2026-10-28): preguntas antes de generar. Una llamada chica a la IA propone de 0 a 5 preguntas, cada una con 3 respuestas (la primera es
// la recomendada) y el usuario puede escribir otra. Este archivo es la parte sin IA: qué se le pide, cómo se valida lo que contesta y cómo
// quedan las respuestas en DESIGN.md. Una pregunta que no cumple la forma se descarta; si no queda ninguna, la pantalla no las muestra.

export const MAX_QUESTIONS = 5;
export const OPTIONS_PER_QUESTION = 3;
const MIN_TEXT = 8;
const MAX_QUESTION_CHARS = 220;
const MAX_OPTION_CHARS = 90;
// Letras, colores, fotos y estilo se deciden en otro lado (ficha de marca, panel de fotos, miniaturas): preguntarlos aquí no cambiaría nada.
const OUT_OF_SCOPE = /\b(fonts?|typograph\w*|typeface|colou?rs?|palette|photos?|images?|style|styles|fuentes?|tipograf\w*|letras?|colou?res|colores?|paleta|fotos?|imagen(?:es)?|estilos?)\b/i;

/** Lo que se le pide a la IA. `lang` es el idioma de la interfaz; las preguntas van en el idioma del pedido. */
export function questionsSystem() {
  return (
    'You help a web builder decide what to ask the owner BEFORE a small-business website is generated. ' +
    `Ask at most ${MAX_QUESTIONS} questions, and ONLY those whose answer would visibly change the site and that REQUEST and MATERIAL do not already answer ` +
    '(name, logo, audience, offer, price positioning, how formal or playful it should sound, sections, call to action, languages, locations, booking or payment needs). The answers also steer which art directions get proposed. ' +
    'Never ask about fonts, colors, photos, images or visual style: those are decided elsewhere. Never ask what the material already states. ' +
    `Each question has EXACTLY ${OPTIONS_PER_QUESTION} short answers the owner could pick, the first one being your recommendation for THIS business. ` +
    'Write in the language of the REQUEST. Most requests need 0 to 3 questions: ask fewer when the material is rich, and [] when nothing is missing. ' +
    'Respond with ONLY a JSON object {"questions":[{"q":"<question>","options":["<recommended>","<option 2>","<option 3>"]}]}. No markdown.'
  );
}

export function questionsUser(prompt, materialNote) {
  const material = String(materialNote ?? '').trim();
  return `REQUEST:\n${String(prompt ?? '').slice(0, 4000)}\n\nMATERIAL:\n${material ? material.slice(0, 9000) : '(none attached)'}`;
}

const str = (v, max) => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null);

/** La respuesta de la IA → preguntas válidas [{ id, q, options: [3 textos] }]. Nunca lanza: lo ilegible da []. */
export function parseQuestions(text) {
  let raw;
  try {
    const m = String(text ?? '').match(/\{[\s\S]*\}/);
    raw = m ? JSON.parse(m[0]) : null;
  } catch {
    return [];
  }
  const list = Array.isArray(raw?.questions) ? raw.questions : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const q = str(item?.q, MAX_QUESTION_CHARS);
    const options = Array.isArray(item?.options) ? item.options.map((o) => str(o, MAX_OPTION_CHARS)) : [];
    if (!q || q.length < MIN_TEXT || OUT_OF_SCOPE.test(q)) continue;
    if (options.length !== OPTIONS_PER_QUESTION || options.some((o) => !o)) continue;
    if (new Set(options.map((o) => o.toLowerCase())).size !== OPTIONS_PER_QUESTION) continue;
    if (seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    out.push({ id: `q${out.length + 1}`, q, options });
    if (out.length === MAX_QUESTIONS) break;
  }
  return out;
}

/** ¿Cada pregunta tiene respuesta? (`answers[i]` es el texto elegido o escrito.) */
export function allAnswered(questions, answers) {
  return (questions ?? []).every((_, i) => String(answers?.[i] ?? '').trim().length > 0);
}

/** Las respuestas listas para el brief: [{ question, answer }]. Una sin respuesta no entra. */
export function answersFor(questions, answers) {
  return (questions ?? [])
    .map((q, i) => ({ question: q.q, answer: String(answers?.[i] ?? '').trim().slice(0, 300) }))
    .filter((a) => a.answer);
}

/** Las líneas para «User overrides» de DESIGN.md. */
export function answersLines(owner) {
  return (owner ?? []).map((a) => `- Owner answer — ${a.question} → ${a.answer}`);
}
