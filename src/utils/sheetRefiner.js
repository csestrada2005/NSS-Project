// 6D-P/P2b (2026-10-29): el refinador de prompt, la parte sin IA (como briefQuestions.js). Una llamada al modelo escribe la ficha del proyecto
// (8 piezas, cada línea con su origen) y AQUÍ el código la revisa con las 7 reglas del doc antes de que alguien la vea: una línea que no las
// cumple se corrige, se quita o pasa a Pendientes como pregunta. Es una red para los casos conocidos, no una garantía. Todavía no está
// conectado al flujo (la pantalla «Tu Prompt» y la aprobación son P3); el texto de DESIGN.md usa los títulos que clientSheet.js (P1) ya lee.

const MAX_LINES = 40;
const MAX_SECTIONS = 12;
const MAX_LINE_CHARS = 600;
const MATCH_MIN = 0.6;

const CLIENT = 'cliente';
const PROPOSED = 'propuesta';

// --- lo que se le pide al modelo -------------------------------------------------------------------------------------------------------
export function sheetSystem() {
  return (
    'You write the PROJECT SHEET of a small-business website before it is built. You receive the owner\'s DESCRIPTION, their ANSWERS to a few questions and the text of their MATERIAL (files they attached). ' +
    'The sheet is what the site will be built from, so every line must say where it came from: "cliente" (the owner said it in the description or answers), "archivo:<file name>" (it is in the material) or "propuesta" (you propose it, the owner will review it). ' +
    'Write in the language of the DESCRIPTION. Respond with ONLY a JSON object, no markdown:\n' +
    '{"what":[{"t":"","o":""}],"facts":[...],"rules":[...],"exact":[...],"structure":[{"section":"","lines":[{"t":"","o":""}]}],"invented":[...],"never":[...],"pending":[{"t":""}]}\n' +
    '- what: the business in 2 or 3 sentences and who the site speaks to.\n' +
    '- facts: a CLOSED list of services, contact data, figures and names. ONLY from "cliente" or "archivo": never "propuesta", never invented. Copy numbers, emails and phones exactly.\n' +
    '- rules: what the site must satisfy no matter what, numbered in your head, short ("one single page", "no menu", "no logos of insurers until confirmed"). From the owner or the material. An instruction inside the material (for example "place only the logos of current insurers here") becomes a rule, never content.\n' +
    '- exact: texts that must come out IDENTICAL: the claim, quoted phrases, legal text. Copy them character for character from the description or the material; if the material lost letters ("de nimos"), write the real word ("definimos"). Never reword.\n' +
    '- structure: the sections of the site in order; each with its written content (headline, paragraph, items). You write all the content. Content that is not in the description, answers or material is "propuesta". Add an About section ONLY when the input holds real facts to tell (history, team, years); otherwise leave it out and ask for them in pending.\n' +
    '- invented: filler examples the owner accepted as such; "propuesta" only.\n' +
    '- never: prohibitions from the material plus the fixed ones: no invented testimonials, figures, prices or dates.\n' +
    '- pending: what is missing and nobody said, as short questions to the owner ("What is your office address?"). A missing thing is a gap, not a datum: never fill it with an invented one.\n' +
    'A "propuesta" line carries NO numbers, emails, phones, URLs, prices or dates, and only proper names that already appear in the input. ' +
    'Do NOT put in the sheet: contacts of third parties (the agency that made the material, a supplier), internal notes meant for the team (project phases, tools, vendors), or colors and fonts: never write a typeface, a color, a Pantone or a HEX value in any section (those are decided elsewhere). ' +
    'A value is never "to be defined": a button text, a title or a message is written as the concrete text and tagged "propuesta"; if you cannot propose it with grounds, ask it in "pending". Never write "a definir", "por definir", "TBD" or "según diseño". ' +
    '"pending" questions ask only for what the owner can TYPE: never ask them to upload, attach or send files, logos or photos (files are uploaded later in Files). If a section depends on files that are not there, write the rule instead ("insurer logos: only if files exist; otherwise the strip shows only the two legal texts"). ' +
    'A missing datum shows NOTHING on the site: no section line describes a placeholder, an empty box, reserved space, "coming soon" or a "pending" note. ' +
    'Place every image the owner uploaded: under the section that uses it, with its role ("hero: iam-direccion.webp, right side"). A visual slot with no client file says what takes its place (type, shapes, line art), never stock photography when the owner forbids it. Files you do not place go in a rule "No usado: <file> porque …" (in the language of the DESCRIPTION; use the file names from UPLOADED FILES). ' +
    'Never offer "none / do not show" for something the experience needs (the form confirmation, a call to action, a title): propose a good generic value instead. ' +
    'Structure lines say what a section SHOWS (a headline, a paragraph, a button, an image): never a line that explains why a section exists or what it should "reinforce" ("this section reinforces that…"), and never turn a tone or positioning phrase into a statement of what the business is or is not ("not just another insurer" asks for a solid, trustworthy brand; it never means "it is not an insurer"). ' +
    'The origin tag must be true: "cliente" or "archivo:<name>" only for what is written there; what you deduce or suggest (for example "more than one area" or "no navigation menu" when nobody said it) is "propuesta". ' +
    'Never write HTML or URLs of the owner\'s images in the sheet: name each image by its file name and its role ("illustration salud.webp on the Salud card", "logo priority-logo.webp in the hero"). ' +
    'A rule is "archivo:<name>" ONLY if the material says it; a rule you propose yourself is "propuesta". ' +
    'You cannot open links to claude.ai or pages that need a login: put them in "pending" ("I could not read this link, upload it as a file").'
  );
}

export function sheetUser({ prompt, answers, material, uploads }) {
  const owner = (answers ?? []).map((a) => `- ${a.question} → ${a.answer}`).join('\n');
  // A4: los archivos que el dueño subió (nombre, papel y medidas), para que cada uno tenga un lugar asignado o un «No usado».
  const files = (uploads ?? []).map((u) => `- ${u.name} · ${(u.roles ?? []).join('/') || 'no role'}${u.width && u.height ? ` · ${u.width}x${u.height} px` : ''}`).join('\n');
  return `DESCRIPTION:\n${String(prompt ?? '').slice(0, 4000)}\n\nANSWERS:\n${owner || '(none)'}\n\nMATERIAL:\n${String(material ?? '').trim() || '(none attached)'}${files ? `\n\nUPLOADED FILES (each one needs a place in a section, or a rule "No usado: <file> porque …" in the language of the DESCRIPTION):\n${files}` : ''}`;
}

// --- parser ----------------------------------------------------------------------------------------------------------------------------
// Z6/D: sin negritas de markdown (**): la ficha es texto plano y un texto exacto sale idéntico al original.
const text = (v) => (typeof v === 'string' ? v.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LINE_CHARS) : '');
const origin = (v) => {
  const o = typeof v === 'string' ? v.trim() : '';
  if (o === CLIENT || o === PROPOSED) return o;
  return /^archivo:.+/.test(o) ? o.slice(0, 80) : PROPOSED; // un origen ilegible es el más restrictivo
};
const lines = (arr, forced) =>
  (Array.isArray(arr) ? arr : []).slice(0, MAX_LINES).map((l) => ({ t: text(l?.t), o: forced ?? origin(l?.o) })).filter((l) => l.t);

/** La respuesta del modelo → la ficha limpia, o null si no se pudo leer. */
export function parseSheet(raw) {
  let j;
  try {
    const m = String(raw ?? '').match(/\{[\s\S]*\}/);
    j = m ? JSON.parse(m[0]) : null;
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object') return null;
  const sheet = {
    what: lines(j.what), facts: lines(j.facts), rules: lines(j.rules), exact: lines(j.exact),
    structure: (Array.isArray(j.structure) ? j.structure : []).slice(0, MAX_SECTIONS)
      .map((s) => ({ section: text(s?.section).slice(0, 80), lines: lines(s?.lines) })).filter((s) => s.section),
    invented: lines(j.invented, PROPOSED), never: lines(j.never),
    pending: (Array.isArray(j.pending) ? j.pending : []).slice(0, MAX_LINES).map((l) => ({ t: text(typeof l === 'string' ? l : l?.t) })).filter((l) => l.t),
  };
  const any = sheet.what.length + sheet.facts.length + sheet.rules.length + sheet.exact.length + sheet.structure.length;
  return any > 0 ? sheet : null;
}

// --- las reglas del código ---------------------------------------------------------------------------------------------------------
/** Letras y números en minúscula, sin espacios y sin «fi/fl/ff»: los PDFs pierden esas ligaduras («de nimos» = «definimos»). */
export const canon = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/ffi|ffl|ff|fi|fl/g, '');

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const URL_RE = /https?:\/\/[^\s)>\]"']+|www\.[^\s)>\]"']+/gi;
const MONTHS = /\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|january|february|march|april|june|july|august|september|october|november|december)\b/i;
const PRICE = /(\$|€|£|\b(mxn|usd|eur|pesos|dólares|dolares|euros)\b)/i;
const AGENCY = /dise[ñn]ad[oa]\s+por|desarrollad[oa]\s+por|creado\s+por|hecho\s+por|elaborad[oa]\s+por|agencia|designed\s+by|created\s+by|built\s+by|made\s+by|agency/i;
const INTERNAL = /\bfase\s*\d+\w?\b|\bphase\s*\d+\w?\b|\bnebu\b|\bclaude\b/i;
/** Regla 5 de la ficha, para quien más lo necesite (6E-F · Y5): ¿es una nota interna del equipo y no algo para el dueño? */
export const isInternalNote = (t) => INTERNAL.test(String(t ?? ''));
// (?!\p{L}) en vez de \b: el \b de JS no ve la «í» como letra.
const INSTRUCTION = /\b(colocar|insertar|incluir|poner|place|insert|put)\s+(aqu[ií]|here)(?!\p{L})/iu;
const UNREADABLE_LINK = /https?:\/\/(?:[\w-]+\.)*claude\.ai[^\s)>\]"']*|https?:\/\/[^\s)>\]"']*(?:login|signin|sign-in|accounts\.google)[^\s)>\]"']*/gi;

const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
// Una cifra completa (con sus separadores) y, si la sigue una palabra, esa palabra: «5,000 familias», «24/7», «20 años».
const NUM_WORD = /(\d[\d.,/:-]*\d|\d)(?:[ \t]+(\p{L}+))?/gu;
const digitsOf = (s) => String(s).replace(/\D/g, '');
const domainOf = (contact) => String(contact).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^.*@/, '').split(/[/?#]/)[0];
const wordsOf = (s) => String(s ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Nombres propios probables: palabras con mayúscula que no abren frase ni etiqueta. */
// Siglas de uso común: no son nombre de nadie (GNP, que es una aseguradora, sí cuenta).
const ACRONYMS = new Set(['CTA', 'FAQ', 'SEO', 'URL', 'PDF', 'CRM', 'API', 'USB', 'RFC', 'CURP', 'IVA', 'ISR']);
// Siglas en plural («PDFs», «CTAs», «FAQs») tampoco son nombre de nadie.
const PLURAL_ACRONYM = /^\p{Lu}{2,}s$/u;

function properNames(t) {
  return [...String(t).matchAll(/(?<!^)(?<![.!?:¿¡(«"“‘'—–|]\s*)\b\p{Lu}[\p{L}]{2,}/gu)].map((m) => m[0]).filter((w) => !ACRONYMS.has(w) && !PLURAL_ACRONYM.test(w));
}

// Z6/B: la numeración de una lista («7. No usar…») no es una cifra del negocio.
// Z7: un nombre de archivo de imagen («ilustracion-1.webp») tampoco es una cifra ni un nombre.
const IMAGE_FILE = /[\w.%-]+\.(?:webp|png|jpe?g|svg|gif|avif)(?![\w])/gi;
// 6E: «TARJETA 1 — Salud» / «Paso 3»: el número ordena la ficha, no es una cifra del negocio (la 4.ª ficha de Priority perdió sus 5 tarjetas por esto).
const STRUCT_NUM = /(?<!\p{L})(tarjeta|card|paso|step|secci[oó]n|section|bloque|block|[áa]rea|punto|[ií]tem|item)\s+\d{1,2}(?!\d)/giu;
const noListNumber = (t) => String(t).replace(/^\s*\d{1,2}[.)]\s+/, '').replace(IMAGE_FILE, ' ').replace(STRUCT_NUM, '$1');

/** ¿Esta línea trae algo que no está en la entrada? Devuelve el motivo o ''. */
function unsupported(line, src) {
  const t = noListNumber(line);
  for (const e of t.match(EMAIL) ?? []) if (!src.lower.includes(e.toLowerCase())) return `correo ${e}`;
  for (const u of t.match(URL_RE) ?? []) if (!src.lower.includes(u.toLowerCase().replace(/[.,;]+$/, ''))) return `url ${u}`;
  let rest = t.replace(EMAIL, ' ').replace(URL_RE, ' ');
  // Teléfonos: por sus dígitos seguidos (da igual cómo estén separados); salen del texto antes de mirar las cifras sueltas.
  for (const p of rest.match(PHONE) ?? []) {
    const d = digitsOf(p);
    if (d.length < 8) continue;
    if (![...src.phones].some((s) => s.includes(d) || d.includes(s))) return `teléfono ${p.trim()}`;
    rest = rest.replace(p, ' ');
  }
  // Cifras: completas con sus separadores («5,000», «24/7») y, si les sigue una palabra, juntas («20 años»).
  for (const m of rest.matchAll(NUM_WORD)) {
    const [, n, w] = m;
    if (!src.numTokens.has(n)) return `número ${n}`;
    if (w && !src.numWords.has(`${n}|${canon(w)}`)) return `cifra «${n} ${w}»`;
  }
  for (const w of properNames(t)) if (!src.words.has(canon(w))) return `nombre ${w}`;
  return '';
}

/** Una línea «propuesta» no trae datos: números, correos, teléfonos, URLs, precios ni fechas, y solo nombres que ya estaban. */
function proposedData(line, src) {
  const t = noListNumber(line);
  if (/\d/.test(t) || t.match(EMAIL)) return 'dato';
  if (t.match(URL_RE)) return 'url';
  if (PRICE.test(t) || MONTHS.test(t)) return 'precio o fecha';
  for (const w of properNames(t)) if (!src.words.has(canon(w))) return `nombre ${w}`;
  return '';
}

/**
 * El segmento de la fuente que más se parece a `t` (para restituir un texto exacto que la IA cambió), o null.
 * Z6/A: se prueban ventanas de 1 a 4 segmentos seguidos (un texto de dos frases, o partido en dos renglones del PDF, se encuentra
 * completo) y solo vale un segmento que cubra casi todas las palabras del texto: nunca se restituye la mitad.
 */
function closestSegment(t, source) {
  const want = new Set(wordsOf(t).map(canon).filter(Boolean));
  if (want.size === 0) return null;
  const segs = String(source).split(/(?<=[.!?…»”"])\s+|\n+/).filter((s) => s.trim());
  let best = null;
  let bestScore = 0;
  for (let i = 0; i < segs.length; i++) {
    for (let len = 1; len <= 4 && i + len <= segs.length; len++) {
      const seg = segs.slice(i, i + len).join(' ');
      const got = new Set(wordsOf(seg).map(canon).filter(Boolean));
      if (got.size === 0) continue;
      let inter = 0;
      for (const w of want) if (got.has(w)) inter++;
      const score = inter / (want.size + got.size - inter);
      if (score > bestScore) { bestScore = score; best = seg; }
    }
  }
  if (bestScore < MATCH_MIN) return null;
  const got = new Set(wordsOf(best).map(canon).filter(Boolean));
  let inter = 0;
  for (const w of want) if (got.has(w)) inter++;
  return inter / want.size >= 0.8 ? text(best) : null; // el segmento cubre casi todo lo que la IA escribió (nunca la mitad)
}

/**
 * Z6/A: «Salud — lo que cambia: 'cuando necesitas…'» es una etiqueta y el texto citado. Devuelve solo el texto citado, o null si la línea no
 * tiene esa forma (etiqueta corta sin comillas, «:», comilla, texto, comilla).
 */
export function unlabel(t) {
  const m = /^([^'"“”«»‘’:]{1,90}):\s*['"“«‘]([\s\S]+?)['"”»’]\.?$/.exec(String(t).trim());
  return m ? text(m[2]) : null;
}

/** Donde está `needle` en la fuente: su línea y la anterior (el crédito de la agencia va en la misma línea o justo antes). */
function contextOf(needle, source) {
  const rows = source.split('\n');
  const i = rows.findIndex((r) => r.toLowerCase().includes(needle.toLowerCase()));
  return i < 0 ? '' : rows.slice(Math.max(0, i - 1), i + 1).join(' ');
}

// Z7: la ficha no lleva HTML ni URLs de las imágenes del cliente: <img src="…/8ace4a0a-logo.webp"> pasa a «logo.webp».
const IMG_TAG = /<img\b[^>]*>/gi;
const OWN_ASSET_URL = /https?:\/\/[\w.-]+\.supabase\.co\/storage\/v1\/object\/public\/project-assets\/[^\s"'<>)]+/gi;
const IMAGE_URL = /\.(?:webp|png|jpe?g|svg|gif|avif)(?:[?#][^\s]*)?$/i;
const isOwnAsset = (url) => /supabase\.co\/storage\/v1\/object\/public\/project-assets\//i.test(url) || IMAGE_URL.test(url);
function assetName(url) {
  const last = String(url).split(/[?#]/)[0].split('/').pop() ?? '';
  let name = last;
  try { name = decodeURIComponent(last); } catch { /* se queda como vino */ }
  return name.replace(/^[0-9a-f]{8}-/i, '');
}
/** Quita el HTML de imágenes y las URLs del storage de Wyrd, dejando el nombre del archivo. */
export function cleanAssetMarkup(t) {
  return String(t)
    .replace(IMG_TAG, (tag) => {
      const src = /src\s*=\s*['"]([^'"]+)['"]/i.exec(tag)?.[1];
      const alt = /alt\s*=\s*['"]([^'"]*)['"]/i.exec(tag)?.[1];
      return src ? assetName(src) : (alt || 'imagen');
    })
    .replace(OWN_ASSET_URL, (u) => assetName(u))
    .replace(/\s+/g, ' ')
    .trim();
}

const SECTIONS = ['what', 'facts', 'rules', 'exact', 'invented', 'never'];

const IMG_NAME = /[\w%.-]+\.(?:webp|png|jpe?g|svg|gif|avif)(?![\w])/gi;
const stemOf = (n) => String(n).replace(/\.[a-z0-9]+$/i, '').toLowerCase();
/** A4: «priority-logo-horizontal-clear.png» → «priority-logo-horizontal-clear.webp» si lo subido se llama así y solo cambia la extensión (y es un único archivo). */
export function fixAssetNames(text, uploads) {
  const names = (uploads ?? []).map((u) => u.name).filter(Boolean);
  if (names.length === 0) return text;
  return String(text).replace(IMG_NAME, (m) => {
    if (names.some((n) => n.toLowerCase() === m.toLowerCase())) return m;
    const same = names.filter((n) => stemOf(n) === stemOf(m));
    return same.length === 1 ? same[0] : m;
  });
}

// qa/WYRD_REFINADOR_Y_GENERADOR.md · A1–A3, A7. Una red para los casos conocidos, como el resto de las reglas.
// Solo marcadores («por definir», «texto a definir»), no el verbo («te ayudamos a definir a quién proteger»), y solo en líneas que la IA propuso.
const TO_DEFINE = /(?<!\p{L})por\s+(?:definir|determinar)|[:—–]\s*a\s+(?:definir|determinar)(?!\p{L})|(?<!\p{L})(?:texto|valor|contenido|dato|copy|mensaje|t[ií]tulo|fecha|nombre|etiqueta|leyenda)\s+a\s+(?:definir|determinar)|(?<!\p{L})tbd(?!\p{L})|(?<!\p{L})seg[uú]n\s+dise[ñn]o|to\s+be\s+(?:defined|determined)/iu;
// Una línea de Estructura que explica para qué sirve la sección («Esta sección refuerza que…») es una instrucción, no algo que se muestra.
const INTENT_LINE = /^\s*(?:esta|la|esa)\s+secci[oó]n\s+(?:refuerza|busca|sirve|pretende|comunica|transmite|debe|existe|ayuda\s+a|tiene\s+como)|^\s*(?:this|the)\s+section\s+(?:reinforces|aims|serves|should|exists|conveys)|^\s*el\s+objetivo\s+de\s+(?:esta|la)\s+secci[oó]n/iu;
const PLACEHOLDER_LINE = /(?:espacio|hueco|recuadro|marcador)\s+(?:reservado|vac[ií]o)|pr[oó]ximamente|pendiente\s+de\s+provisi[oó]n|(?:cuando|en\s+cuanto)\s+el\s+cliente|coming\s+soon|reserved\s+space|placeholder/iu;
const FONT_LINE = /^\s*(?:tipograf[ií]as?|fuentes?\s+(?:de\s+)?(?:titulares?|cuerpo|texto|encabezados?)|typefaces?|fonts?)(?!\p{L})/iu;
const COLOR_LINE = /(?<!\p{L})(?:pantone|cmyk|rgb)(?!\p{L})|#[0-9a-f]{6}(?![0-9a-f])|^\s*colou?r(?:es)?\s+(?:corporativ\w*|de\s+(?:la\s+)?marca|principal(?:es)?|secundari\w*|brand|primary|secondary)/iu;
const ASK_DELIVERY = /(?<!\p{L})(?:s[uú]b(?:e|ir|a|as)\w*|adjunta\w*|proporciona\w*|env[ií]a\w*|mand[ae]\w*|comparte\w*|carga|upload|attach|send|provide)(?!\p{L})/iu;
const FILE_WORD = /(?<!\p{L})(?:archivos?|logos?|logotipos?|fotos?|fotograf[ií]as?|im[aá]genes?|files?|images?|photos?)(?!\p{L})/iu;
/**
 * A1+A8: «Botón de envío: texto a definir en diseño, tono cálido y sin presión» → «Botón de envío: Iniciar la conversación». Lo que la experiencia
 * necesita (botón de envío, confirmación del formulario, llamada a la acción) se resuelve con un valor genérico bueno, marcado «propuesta» para que
 * el dueño lo vea y lo edite. null si la línea no es de esas: entonces sale y queda la pregunta.
 */
const WARM = /c[aá]lid|sin\s+presi[oó]n|warm|no\s+pressure|friendly|cercan/i;
const SPANISH = /[áéíóúñ¿¡]|(?<!\p{L})(?:bot[oó]n|mensaje|env[ií]o|texto|t[ií]tulo|formulario|confirmaci[oó]n|llamada)(?!\p{L})/iu;
export function concreteDefault(line) {
  const t = String(line);
  const es = SPANISH.test(t);
  const label = t.includes(':') ? t.slice(0, t.indexOf(':')).trim() : '';
  const make = (fallbackLabel, value) => `${label || fallbackLabel}: ${value}`;
  if (/bot[oó]n.*(?:env[ií]o|enviar)|submit\s+button|send\s+button/i.test(label || t)) {
    return es ? make('Botón de envío', WARM.test(t) ? 'Iniciar la conversación' : 'Enviar mensaje') : make('Submit button', WARM.test(t) ? 'Start the conversation' : 'Send message');
  }
  if (/confirmaci[oó]n|mensaje\s+de\s+(?:gracias|[eé]xito)|thank[- ]you|confirmation/i.test(label || t)) {
    return es ? make('Confirmación del formulario', 'Gracias, recibimos tu mensaje.') : make('Form confirmation', 'Thanks, we received your message.');
  }
  if (/llamada\s+a\s+la\s+acci[oó]n|(?<!\p{L})cta(?!\p{L})|call[- ]to[- ]action/iu.test(label || t)) {
    return es ? make('Llamada a la acción', 'Contáctanos') : make('Call to action', 'Contact us');
  }
  return null;
}

/** A2: de una pregunta de «Falta saber» se quita lo que pide entregar archivos (el campo es texto libre). Devuelve el texto que queda ('' si no queda nada). */
function withoutFileRequests(t) {
  return String(t).split(/(?<=[.?!])\s+/).filter((sentence) => !(ASK_DELIVERY.test(sentence) && FILE_WORD.test(sentence))).join(' ').trim();
}

/**
 * Las 7 reglas. `input` = { prompt, answers, material }. Devuelve la ficha corregida y qué se hizo:
 * { sheet, report: { removed: [{rule, line, why}], restored: n, pendingAdded: n, proposed: n } }.
 */
export function enforceSheet(sheet, input) {
  const source = [input?.prompt, ...(input?.answers ?? []).map((a) => `${a.question} ${a.answer}`), input?.material].filter(Boolean).join('\n');
  const src = {
    lower: source.toLowerCase(),
    numTokens: new Set([...source.matchAll(NUM_WORD)].map((m) => m[1])),
    numWords: new Set([...source.matchAll(NUM_WORD)].filter((m) => m[2]).map((m) => `${m[1]}|${canon(m[2])}`)),
    phones: new Set((source.match(PHONE) ?? []).map(digitsOf).filter((d) => d.length >= 8)),
    words: new Set(wordsOf(source).map(canon).filter(Boolean)),
    canon: canon(source),
  };
  const removed = [];
  const demoted = [];
  const addPending = [];
  let restored = 0;
  let cleaned = 0;
  let relabeled = 0;
  const s = {
    ...sheet,
    ...Object.fromEntries(SECTIONS.map((k) => [k, sheet[k].map((l) => ({ ...l }))])),
    structure: sheet.structure.map((x) => ({ ...x, lines: x.lines.map((l) => ({ ...l })) })),
    pending: sheet.pending.map((l) => ({ ...l })),
  };

  // Z7: sin HTML ni URLs de assets en ninguna línea (queda el nombre del archivo).
  const clean = (l) => {
    const t = cleanAssetMarkup(l.t);
    if (t !== l.t) { l.t = t; cleaned++; }
  };
  for (const k of SECTIONS) s[k].forEach(clean);
  s.structure.forEach((x) => x.lines.forEach(clean));

  // A4: nombres de archivo con la extensión que de verdad se subió.
  let renamed = 0;
  const rename = (l) => {
    const t = fixAssetNames(l.t, input?.uploads);
    if (t !== l.t) { l.t = t; renamed++; }
  };
  for (const k of SECTIONS) s[k].forEach(rename);
  s.structure.forEach((x) => x.lines.forEach(rename));

  // Z7: una regla «archivo:» solo lo es si el material la dice. Si sus palabras salen de lo que escribió el dueño es «cliente»;
  // si no salen de ninguno, la propuso la IA: «propuesta».
  const materialWords = new Set(wordsOf(input?.material).map(canon).filter(Boolean));
  const ownerWords = new Set(wordsOf([input?.prompt, ...(input?.answers ?? []).map((a) => a.question + ' ' + a.answer)].filter(Boolean).join(' ')).map(canon).filter(Boolean));
  const coverage = (t, set) => {
    const ws = wordsOf(noListNumber(t)).filter((w) => w.length >= 4).map(canon).filter(Boolean);
    return ws.length < 3 ? 1 : ws.filter((w) => set.has(w)).length / ws.length;
  };
  for (const l of s.rules) {
    if (!l.o.startsWith('archivo:') || coverage(l.t, materialWords) >= 0.6) continue;
    l.o = coverage(l.t, ownerWords) >= 0.6 ? CLIENT : PROPOSED;
    relabeled++;
  }

  // Aplica `check(line, sectionKey)` a cada línea con contenido; si devuelve un motivo, la línea sale.
  const sweep = (check) => {
    const run = (arr, key) => arr.filter((l) => {
      const why = check(l, key);
      if (why) { removed.push({ rule: why.rule, line: l.t, why: why.why }); return false; }
      return true;
    });
    for (const k of SECTIONS) s[k] = run(s[k], k);
    s.structure = s.structure.map((x) => ({ ...x, lines: run(x.lines, 'structure') }));
  };

  // 5. Notas internas fuera.
  sweep((l) => (INTERNAL.test(l.t) ? { rule: 5, why: 'nota interna' } : null));

  // 5b. Una regla que la IA propuso sobre la ficha misma («los colores los define el equipo de diseño fuera de esta hoja») es nota interna.
  sweep((l) => (l.o === PROPOSED && /fuera\s+de\s+esta\s+hoja|equipo\s+de\s+dise[ñn]o/i.test(l.t) ? { rule: 5, why: 'nota interna del equipo' } : null));

  // A7. Letras y colores no van en la ficha (los lee la ficha de marca del material): una línea de Hechos que los trae sale.
  sweep((l, key) => (key === 'facts' && (FONT_LINE.test(l.t) || COLOR_LINE.test(l.t)) ? { rule: 'A7', why: 'letras y colores se deciden en la ficha de marca' } : null));

  // A1. Nunca un valor por definir: sale y queda la pregunta.
  sweep((l) => {
    if (l.o !== PROPOSED || !TO_DEFINE.test(l.t)) return null; // lo que viene del cliente o de su archivo nunca se toca
    const concrete = concreteDefault(l.t);
    if (concrete) { l.t = concrete; l.o = PROPOSED; return null; }
    addPending.push(`Quedó sin definir: «${l.t.slice(0, 120)}». ¿Qué va ahí?`);
    return { rule: 'A1', why: 'valor por definir' };
  });

  // A3. Sin respuesta no se muestra nada: ni un hueco, ni un «próximamente», en ninguna sección.
  sweep((l, key) => (key === 'structure' && PLACEHOLDER_LINE.test(l.t) ? { rule: 'A3', why: 'describe un hueco o un aviso en el sitio' } : null));

  // A10. «Esta sección refuerza que Priority no es una aseguradora…»: describe una intención, no un contenido; el generador la convertía en copy (y mal leída).
  sweep((l, key) => (key === 'structure' && INTENT_LINE.test(l.t) ? { rule: 'A10', why: 'describe la intención de la sección, no lo que muestra' } : null));

  // A2. Las preguntas de Falta saber piden solo texto: se quita lo que pide archivos, logos o fotos (el campo no los recibe).
  s.pending = s.pending.flatMap((p) => {
    const kept = withoutFileRequests(p.t);
    if (kept === p.t) return [p];
    removed.push({ rule: 'A2', line: p.t, why: kept ? 'pedía entregar archivos; se dejó la pregunta' : 'solo pedía entregar archivos' });
    return kept ? [{ ...p, t: kept }] : [];
  });

  // 6. Una instrucción del material no es contenido: sale y queda la pregunta.
  sweep((l) => {
    if (!INSTRUCTION.test(l.t)) return null;
    addPending.push(`El material trae una instrucción que no pude aplicar sola: «${l.t.slice(0, 120)}». ¿Cómo la resolvemos?`);
    return { rule: 6, why: 'instrucción del material' };
  });

  // 4b. Un correo o URL del material cuyo dominio no lleva el nombre del negocio no es del negocio hasta que el dueño lo diga: sale
  // y se pregunta «¿Este contacto es tuyo? <dato>». Sin nombre de proyecto no se puede juzgar, y lo que el dueño escribió él mismo se respeta.
  const nameWords = wordsOf(input?.projectName).map(canon).filter((w) => w.length >= 3);
  const ownerText = [input?.prompt, ...(input?.answers ?? []).map((a) => `${a.question} ${a.answer}`)].filter(Boolean).join('\n').toLowerCase();
  if (nameWords.length > 0) {
    sweep((l) => {
      for (const c of [...(l.t.match(EMAIL) ?? []), ...(l.t.match(URL_RE) ?? [])]) {
        const contact = c.replace(/[.,;]+$/, '');
        if (isOwnAsset(contact)) continue; // Z7: un asset del propio proyecto o una imagen no es el contacto de nadie
        if (!src.lower.includes(contact.toLowerCase()) || ownerText.includes(contact.toLowerCase())) continue;
        const dom = canon(domainOf(contact));
        if (nameWords.some((w) => dom.includes(w))) continue;
        addPending.push(`¿Este contacto es tuyo? ${contact}`);
        return { rule: 4, why: 'contacto cuyo dominio no es del negocio' };
      }
      return null;
    });
  }

  // 4. Datos de terceros fuera (la agencia que hizo el material): sale y se pregunta sin repetir el dato.
  let asked4 = false;
  sweep((l) => {
    for (const c of [...(l.t.match(EMAIL) ?? []), ...(l.t.match(/\+?\d[\d\s().-]{7,}\d/g) ?? [])]) {
      if (AGENCY.test(contextOf(c, source))) {
        if (!asked4) addPending.push('Encontré un contacto que parece de quien hizo tu material, no de tu negocio. ¿Hay un contacto tuyo que deba salir?');
        asked4 = true;
        return { rule: 4, why: 'contacto de un tercero' };
      }
    }
    return null;
  });

  // 2. Hechos con fuente: nada propuesto, y todo número, correo, URL o nombre debe estar en la entrada.
  sweep((l, key) => {
    if (key !== 'facts') return null;
    if (l.o === PROPOSED) return { rule: 2, why: 'un hecho no puede ser propuesta' };
    const why = unsupported(l.t, src);
    return why ? { rule: 2, why: `sin fuente: ${why}` } : null;
  });

  // 2b. En las demás secciones, una línea «cliente» o «archivo» con un dato sin fuente no se borra: pasa a «propuesta» (la IA la marcó mal)
  // y la regla 3 la quita si trae datos. Los textos exactos tienen su propia regla (1).
  const demote = (l) => {
    if (l.o === PROPOSED) return;
    const why = unsupported(l.t, src);
    if (!why) return;
    demoted.push({ line: l.t, why });
    l.o = PROPOSED;
  };
  for (const k of ['what', 'rules', 'never']) s[k].forEach(demote);
  s.structure.forEach((x) => x.lines.forEach(demote));

  // 3. Lo propuesto no trae datos.
  sweep((l, key) => {
    if (l.o !== PROPOSED || key === 'facts') return null;
    const why = proposedData(l.t, src);
    return why ? { rule: 3, why: `propuesta con ${why}` } : null;
  });

  // A9: la misma verdad en las demás secciones de texto libre (las que sobrevivieron; Hechos y Textos exactos tienen sus reglas 2 y 1).
  for (const l of [...s.what, ...s.never, ...s.structure.flatMap((x) => x.lines)]) {
    if (!l.o.startsWith('archivo:') || coverage(l.t, materialWords) >= 0.6) continue;
    l.o = coverage(l.t, ownerWords) >= 0.6 ? CLIENT : PROPOSED;
    relabeled++;
  }

  // 1. Lo textual es textual: cada texto exacto debe estar en la entrada; si la IA cambió una palabra se restituye el original.
  s.exact = s.exact.flatMap((l) => {
    if (l.o === PROPOSED) { removed.push({ rule: 1, line: l.t, why: 'un texto exacto no puede ser propuesta' }); return []; }
    if (src.canon.includes(canon(l.t))) return [l];
    // Z6/A: con etiqueta («Salud — lo que cambia: '…'») se busca solo el texto citado, y el exacto queda sin la etiqueta.
    const inner = unlabel(l.t);
    if (inner && src.canon.includes(canon(inner))) return [{ ...l, t: inner }];
    const seg = closestSegment(inner ?? l.t, source);
    if (seg) { restored++; return [{ ...l, t: seg }]; }
    removed.push({ rule: 1, line: l.t, why: 'no está en la entrada' });
    addPending.push('No pude confirmar uno de los textos exactos en lo que enviaste. ¿Me lo pasas tal cual?');
    return [];
  });

  // 7. Links que Wyrd no puede abrir: a Pendientes, nunca como si se hubieran leído.
  // Una sola pregunta y sin nombrar el sitio (la ficha no debe repetir nombres de herramientas internas).
  if ((source.match(UNREADABLE_LINK) ?? []).length > 0) addPending.push('No pude leer un link de lo que enviaste (pide iniciar sesión), súbelo como archivo.');

  for (const t of addPending) if (!s.pending.some((p) => p.t === t)) s.pending.push({ t });

  const all = [...SECTIONS.flatMap((k) => s[k]), ...s.structure.flatMap((x) => x.lines)];
  return { sheet: s, report: { removed, demoted, cleaned, renamed, relabeled, restored, pendingAdded: addPending.length, proposed: all.filter((l) => l.o === PROPOSED).length } };
}

// --- DESIGN.md -------------------------------------------------------------------------------------------------------------------------
const tag = (l) => ` (${l.o})`;
const bullets = (arr, withTag = true) => arr.map((l) => `- ${l.t}${withTag ? tag(l) : ''}`);

/**
 * La sección «## Ficha del cliente» de DESIGN.md. Los títulos «Reglas obligatorias», «Textos exactos» y «No hacer» son los que
 * clientSheet.js (P1) lee; «Textos exactos» va sin etiqueta para que se copie tal cual.
 */
export function sheetMarkdown(sheet) {
  const part = (title, body) => (body.length > 0 ? [`### ${title}`, ...body, ''] : []);
  return [
    '## Ficha del cliente', '',
    'The build follows this sheet. Where it disagrees with a generic Wyrd rule, the sheet wins. Tags: (cliente) the owner said it, (archivo:<name>) it is in their material, (propuesta) proposed by Wyrd for the owner to review.', '',
    ...part('Qué es', bullets(sheet.what)),
    ...part('Hechos', bullets(sheet.facts)),
    ...part('Reglas obligatorias', bullets(sheet.rules)),
    ...part('Textos exactos', bullets(sheet.exact, false)),
    ...(sheet.structure.length > 0 ? ['### Estructura', ...sheet.structure.flatMap((x) => [`#### ${x.section}`, ...bullets(x.lines)]), ''] : []),
    ...part('Inventado a propósito', bullets(sheet.invented)),
    ...part('No hacer', bullets(sheet.never)),
    ...part('Pendientes', sheet.pending.map((p) => `- ${p.t}`)),
  ].join('\n');
}

/** Cuántas líneas propuestas quedan por revisar (el contador de la pantalla de P3): las que el dueño aún no editó ni confirmó (`r`). */
export function proposedCount(sheet) {
  return [...SECTIONS.flatMap((k) => sheet[k]), ...sheet.structure.flatMap((x) => x.lines)].filter((l) => l.o === PROPOSED && !l.r).length;
}

/** Los nombres de las secciones de la Estructura, en orden: lo que manda sobre `Sections` del brief. */
export function sheetSections(sheet) {
  const seen = new Set();
  return (sheet?.structure ?? []).map((x) => String(x.section ?? '').trim().slice(0, 40)).filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).slice(0, MAX_SECTIONS);
}

// Z6/F: «no sé», «no entendí» o «no» a un Pendiente no es un dato: sigue pendiente.
const EMPTY_ANSWER = /^(no|no se|no sé|no lo se|no lo sé|no entendi|no entendí|ni idea|n\/a|ninguno|ninguna|-)?$/i;

/**
 * La ficha aprobada. `draft` trae las marcas de la pantalla: `r` = el dueño editó o confirmó la línea (una propuesta revisada pasa a ser suya);
 * `answers` = lo que contestó a los Pendientes (por índice; lo contestado entra a Hechos como suyo, lo vacío sigue pendiente y esa parte no sale).
 */
export function approveSheet(draft, answers = []) {
  const keep = (arr) => arr.map((l) => ({ t: text(l.t), o: l.r && l.o === PROPOSED ? CLIENT : l.o })).filter((l) => l.t);
  const out = { ...draft };
  for (const k of SECTIONS) out[k] = keep(draft[k] ?? []);
  out.structure = (draft.structure ?? []).map((x) => ({ section: x.section, lines: keep(x.lines) })).filter((x) => x.lines.length > 0);
  const pending = [];
  (draft.pending ?? []).forEach((p, i) => {
    const a = EMPTY_ANSWER.test(text(answers[i]).replace(/[.!¡?¿\s]+$/g, '').replace(/^[¡¿\s]+/, '')) ? '' : text(answers[i]);
    if (a) out.facts.push({ t: `${p.t.replace(/[¿?]/g, '').trim()}: ${a}`, o: CLIENT });
    else pending.push({ t: p.t });
  });
  out.pending = pending;
  return out;
}
