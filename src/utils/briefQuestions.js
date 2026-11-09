// 6D-2 (2026-10-28): preguntas antes de generar. Una llamada chica a la IA propone de 0 a 5 preguntas, cada una con 3 respuestas (la primera es
// la recomendada) y el usuario puede escribir otra. Este archivo es la parte sin IA: qué se le pide, cómo se valida lo que contesta y cómo
// quedan las respuestas en DESIGN.md. Una pregunta que no cumple la forma se descarta; si no queda ninguna, la pantalla no las muestra.

import { FORM_DEST_LINE, classifyFormAnswer } from './formDestination.js';
import { STOCK_LINE, classifyStockAnswer } from './stockPhotos.js';
import { AGENDA_LINE, classifyAgendaAnswer } from './agendaGoogle.js';

export const MAX_QUESTIONS = 5;
export const OPTIONS_PER_QUESTION = 3;
const MIN_TEXT = 8;
const MAX_QUESTION_CHARS = 220;
const MAX_OPTION_CHARS = 90;
const MAX_WHY_CHARS = 140;
/** Igual que el tope del material en el brief (DesignBriefService): con menos, la pregunta podría pedir lo que el material ya dice. */
export const MATERIAL_CHARS = 120_000;
/** Respuesta de una pregunta de dato cuando el dueño pulsa «No tengo / no mostrar» (la pantalla la manda en lugar de texto). */
export const NO_DATA = '__no_data__';
// Letras, colores y estilo se deciden en otro lado (ficha de marca, miniaturas): preguntarlos aquí no cambiaría nada.
const OUT_OF_SCOPE = /\b(fonts?|typograph\w*|typeface|colou?rs?|palette|style|styles|fuentes?|tipograf\w*|letras?|colou?res|colores?|paleta|estilos?)\b/i;
// Fotos e imágenes tampoco se preguntan (panel de fotos)... salvo las que son prueba social: «¿tienes fotos de gente usando tu producto?».
const MEDIA = /\b(photos?|images?|fotos?|imagen(?:es)?)\b/i;
const SOCIAL_PROOF = /\b(people|persons?|customers?|clients?|users?|testimonials?|reviews?|gente|personas?|clientes?|usuarios?|testimonios?|reseñas?)\b/i;
// Lo que Wyrd no hace: plataformas de correo ni automatización de terceros (los formularios llegan por correo, WhatsApp o un panel propio).
const NOT_BUILT = /\b(klaviyo|mailchimp|sendgrid|hubspot|zapier|activecampaign|brevo)\b/i;
// A8: lo que la experiencia necesita (confirmación del formulario, texto de un botón o CTA, un título) no se pregunta como dato con salida «No tengo / no mostrar»: Wyrd pone un valor genérico bueno.
const EXPERIENCE_NEEDS = /\b(confirmaci[oó]n|mensaje\s+de\s+(?:gracias|[eé]xito)|bot[oó]n|llamada\s+a\s+la\s+acci[oó]n|cta|t[ií]tulo|titular|confirmation|thank[- ]you\s+message|button|call[- ]to[- ]action|headline|title)\b/i;
// Un panel, CRM o dashboard es parte del sitio: nadie pregunta dónde vive (2026-11-09).
const PANEL_WORD = /\b(panel(es)?|crm|admin\w*|dashboard|back ?office)\b/i;
const WHERE_LIVES = /\b(d[oó]nde|donde|where)\b.{0,60}\b(viv\w*|aloj\w*|host\w*|live|lives|ubic\w*|estar[aá]|alojad\w*)/i;
const PANEL_PLACE = (q) => PANEL_WORD.test(q) && WHERE_LIVES.test(q);
const outOfScope = (q) => PANEL_PLACE(q) || OUT_OF_SCOPE.test(q) || NOT_BUILT.test(q) || (MEDIA.test(q) && !SOCIAL_PROOF.test(q));

/** Lo que se le pide a la IA. `lang` es el idioma de la interfaz; las preguntas van en el idioma del pedido. */
export function questionsSystem() {
  return (
    'You help a web builder decide what to ask the owner BEFORE a small-business website is generated. ' +
    `Ask at most ${MAX_QUESTIONS} questions, and ONLY those whose answer would visibly change the site and that REQUEST and MATERIAL do not already answer ` +
    '(name, logo, audience, offer, price positioning, how formal or playful it should sound, sections, call to action, languages, locations, booking or payment needs). The answers also steer which art directions get proposed. ' +
    'Never ask about fonts, colors, photos of the product or place, or visual style: those are decided elsewhere (photos of people using the product are social proof and may be asked). Before writing each question, look for its topic in MATERIAL (a form, its fields, a segmentation, a contact, a claim): if the MATERIAL or REQUEST already says it, DO NOT ask it, not even to confirm. Never ask what the material already states. ' +
    'Never ask about things Wyrd cannot build: email platforms (Klaviyo, Mailchimp...), automations or third-party integrations; form messages reach the owner by email, WhatsApp or a panel of the site itself. ' +
    'A panel, CRM, admin area or dashboard is ALWAYS part of the site itself: never ask where it lives or is hosted, unless the REQUEST says it goes elsewhere. ' +
    `There are two kinds of question. "choose" (the default) is a decision (stage, tone, call to action): EXACTLY ${OPTIONS_PER_QUESTION} short answers the owner could pick, the first one being your recommendation for THIS business. ` +
    '"data" is a fact only the owner knows (price, dates, incentive, contact, proof): "kind":"data" and NO options; never invent candidate values for it. Never ask a "data" question about something the site NEEDS (the form confirmation message, the text of a button or call to action, a title): the owner could answer "none" and the site would break; use a "choose" question whose first option is a good generic value, or do not ask. ' +
    'Every question has a "why": one short sentence (max 14 words) telling the owner what that answer defines in the site. ' +
    'Mark with "key":true the ONE question that changes the site the most (for example pre-launch or live campaign); the rest omit it. ' +
    'Write in the language of the REQUEST. Most requests need 0 to 3 questions: ask fewer when the material is rich, and [] when nothing is missing. ' +
    'Respond with ONLY a JSON object {"questions":[{"q":"<question>","why":"<why>","options":["<recommended>","<option 2>","<option 3>"],"key":true},{"q":"<question>","why":"<why>","kind":"data"}]}. No markdown.'
  );
}

export function questionsUser(prompt, materialNote) {
  const material = String(materialNote ?? '').trim();
  return `REQUEST:\n${String(prompt ?? '').slice(0, 4000)}\n\nMATERIAL:\n${material ? material.slice(0, MATERIAL_CHARS) : '(none attached)'}`;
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
    const data = item?.kind === 'data';
    const options = data ? [] : Array.isArray(item?.options) ? item.options.map((o) => str(o, MAX_OPTION_CHARS)) : [];
    if (!q || q.length < MIN_TEXT || outOfScope(q)) continue;
    if (data && EXPERIENCE_NEEDS.test(q)) continue;
    if (!data) {
      if (options.length !== OPTIONS_PER_QUESTION || options.some((o) => !o)) continue;
      if (new Set(options.map((o) => o.toLowerCase())).size !== OPTIONS_PER_QUESTION) continue;
    }
    if (seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    out.push({ q, options, kind: data ? 'data' : undefined, why: str(item?.why, MAX_WHY_CHARS) ?? undefined, key: item?.key === true });
    if (out.length === MAX_QUESTIONS) break;
  }
  // La clave va primero (solo una: la primera que marcó la IA) y los ids se asignan ya en el orden final.
  const keyAt = out.findIndex((x) => x.key);
  const ordered = [...out.filter((_, i) => i === keyAt), ...out.filter((_, i) => i !== keyAt)];
  // Solo las claves que aplican: una pregunta de elegir sin porqué ni marca queda como siempre.
  return ordered.map(({ q, options, kind, why, key }, i) => ({
    id: `q${i + 1}`, q, options, ...(kind ? { kind } : {}), ...(why ? { why } : {}), ...(i === 0 && keyAt >= 0 && key ? { key: true } : {}),
  }));
}

/** ¿Cada pregunta tiene respuesta? (`answers[i]` es el texto elegido o escrito.) */
const QUESTION_STOP = new Set(['cual', 'cuales', 'quiere', 'quieres', 'tiene', 'tienes', 'sitio', 'pagina', 'debe', 'deben', 'puede', 'pueden', 'solo', 'tambien', 'principal', 'which', 'what', 'should', 'would', 'about', 'their', 'there']);
const plain = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Z6/E1: ¿el material ya responde esta pregunta? Sí si 4 o más palabras distintas de la pregunta (de 5+ letras, por su raíz de 5)
 * aparecen juntas en un mismo tramo de 3 renglones del material. Conservador a propósito: una pregunta útil de más es mejor que callar una.
 */
export function answeredByMaterial(question, materialNote) {
  const stems = new Set((plain(question).match(/[a-z]{5,}/g) ?? []).filter((w) => !QUESTION_STOP.has(w)).map((w) => w.slice(0, 5)));
  if (stems.size < 4) return false;
  const rows = plain(materialNote).split(/\r?\n/).filter((r) => r.trim());
  for (let i = 0; i < rows.length; i++) {
    const window = rows.slice(i, i + 3).join(' ');
    const found = new Set((window.match(/[a-z]{5,}/g) ?? []).map((w) => w.slice(0, 5)));
    let n = 0;
    for (const st of stems) if (found.has(st)) n++;
    if (n >= 4) return true;
  }
  return false;
}

export function allAnswered(questions, answers) {
  return (questions ?? []).every((_, i) => String(answers?.[i] ?? '').trim().length > 0);
}

/** Las respuestas listas para el brief: [{ question, answer }]. Una sin respuesta no entra. */
export function answersFor(questions, answers) {
  return (questions ?? [])
    .map((q, i) => {
      const a = String(answers?.[i] ?? '').trim().slice(0, 300);
      // «No tengo / no mostrar» entra como regla: el sitio no muestra ni inventa eso.
      return { question: q.q, answer: a === NO_DATA ? 'NOT PROVIDED — the owner has none: do not show it and do not invent it' : a, ...(q.formDest ? { formDest: true } : {}), ...(q.stock ? { stock: true } : {}), ...(q.agendaStore ? { agendaStore: true } : {}) };
    })
    .filter((a) => a.answer);
}

/** Las líneas para «User overrides» de DESIGN.md. */
export function answersLines(owner) {
  // La respuesta a «¿A dónde llega el formulario?» deja además una línea que el código lee (formDestination.js).
  // La de Unsplash deja «Stock photos: yes|no» (stockPhotos.js): con «no» el sitio se arma sin fotos de banco.
  return (owner ?? []).flatMap((a) => [`- Owner answer — ${a.question} → ${a.answer}`, ...(a.formDest ? [`- ${FORM_DEST_LINE} ${classifyFormAnswer(a.answer)}`] : []), ...(a.stock ? [`- ${STOCK_LINE} ${classifyStockAnswer(a.answer)}`] : []), ...(a.agendaStore ? [`- ${AGENDA_LINE} ${classifyAgendaAnswer(a.answer)}`] : [])]);
}
