// 6D-P/P1 (2026-10-29): «la ficha manda». La ficha del cliente vive en DESIGN.md como «## Ficha del cliente» (la arma P2). Aquí, sin IA:
// se lee qué dice de menú y pie (para que las reglas fijas del primer build cedan) y cuáles son los textos exactos (que no se reescriben).
// Sin ficha, todo devuelve «nada» y el comportamiento es el de siempre.

const SHEET_RE = /^## Ficha del cliente[ \t]*\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m;
// (?!\p{L}) en vez de \b al final: \b de JS no ve la «ú» como letra y «sin menú.» no cerraba.
// Z6/E: solo cuenta «sin menú» como regla COMPLETA (una cláusula entera): «sin menú de navegación interno complejo» pide un menú sencillo.
// La frase tiene que CERRAR la cláusula: nada que la matice después de «menú».
const NO_MENU = /(?<!\p{L})(?:sin\s+(?:men[uú]|navegaci[oó]n)(?:\s+de\s+navegaci[oó]n)?|no\s+(?:men[uú]|nav(?:igation|bar)?)|without\s+(?:a\s+)?(?:menu|nav\w*))$/iu;
const noMenuRule = (rules) => String(rules).split(/\r?\n|[,;.()]/).some((c) => NO_MENU.test(c.replace(/^\s*[-*]\s*/, '').trim()));
const NO_FOOTER = /\b(sin\s+(pie|footer)|no\s+footer|without\s+(a\s+)?footer)(?!\p{L})/iu;

/** El texto de la ficha (sin el título), o '' si el DESIGN.md no trae ficha. */
export function clientSheetText(designMd) {
  const m = SHEET_RE.exec(String(designMd ?? ''));
  return m ? m[1].trim() : '';
}

/** Cuerpo de una subsección «### <título>» de la ficha. */
function subsection(sheet, title) {
  const m = new RegExp(`^### ${title}[ \\t]*\\r?\\n([\\s\\S]*?)(?=^### |(?![\\s\\S]))`, 'mi').exec(sheet);
  return m ? m[1] : '';
}

/**
 * Qué decide la ficha sobre el chrome del primer build. Solo cuentan «Reglas obligatorias» y «No hacer»:
 * una mención suelta en otra parte (un texto del sitio que diga «sin menú») no cambia nada.
 * @returns {{ present: boolean, noHeader: boolean, noFooter: boolean }}
 */
export function sheetChrome(designMd) {
  const sheet = clientSheetText(designMd);
  if (!sheet) return { present: false, noHeader: false, noFooter: false };
  const rules = `${subsection(sheet, 'Reglas obligatorias')}\n${subsection(sheet, 'No hacer')}`;
  return { present: true, noHeader: noMenuRule(rules), noFooter: NO_FOOTER.test(rules) };
}

// Una línea de «Reglas obligatorias» / «No hacer» que habla de fotos de stock Y las rechaza («no usar fotografía de stock», «en lugar de fotografía de stock», «sin stock»).
const STOCK_WORD = /(?<!\p{L})(stock|banco\s+de\s+im[aá]genes|unsplash|pexels|pixabay|shutterstock|istock)(?!\p{L})/iu;
const STOCK_REJECTED = /(?<!\p{L})(no|sin|nunca|prohib\w*|evit\w*|en\s+lugar\s+de|en\s+vez\s+de|instead\s+of|never|without|avoid|don'?t|do\s+not)(?!\p{L})/iu;

/**
 * ¿La ficha deja usar fotos de stock? false si una regla obligatoria o un «No hacer» las rechaza; true si no dice nada (o no hay ficha).
 * UNA sola bandera: el generador no recibe el «pool aprobado» cuando es false y el revisor marca cualquier URL de stock.
 */
export function sheetAllowsStock(designMd) {
  const sheet = clientSheetText(designMd);
  if (!sheet) return true;
  const rules = `${subsection(sheet, 'Reglas obligatorias')}\n${subsection(sheet, 'No hacer')}`;
  return !rules.split(/\r?\n/).some((l) => STOCK_WORD.test(l) && STOCK_REJECTED.test(l));
}

/** Los «Textos exactos» de la ficha, uno por línea de lista. */
export function exactTexts(designMd) {
  return subsection(clientSheetText(designMd), 'Textos exactos')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);
}

const ORIGIN_TAG = /\s*\((?:cliente|propuesta|archivo:.*)\)\s*$/;

/** Los «Hechos» de la ficha, una línea cada uno y sin la etiqueta de origen. */
export function sheetFacts(designMd) {
  return subsection(clientSheetText(designMd), 'Hechos')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').replace(ORIGIN_TAG, '').trim())
    .filter(Boolean);
}

const FORM_WORD = /formulario|\bform\b/i;
const CAPTURE_CUE = /capt|campos?\b|nombre|contacto|tel[eé]fono|correo|email|envi|lead/i;

/** Z1: ¿la ficha aprobada trae un formulario que capta datos? (Reglas, Estructura o Hechos.) */
export function sheetHasDataForm(designMd) {
  const sheet = clientSheetText(designMd);
  if (!sheet) return false;
  const text = ['Reglas obligatorias', 'Estructura', 'Hechos'].map((t) => subsection(sheet, t)).join('\n');
  return text.split(/\r?\n/).some((l) => FORM_WORD.test(l) && CAPTURE_CUE.test(l));
}

/** Z6/E: la plantilla sin el encabezado: Layout.tsx deja de importar y dibujar <Header /> (si no, sale «App Name»). */
export function layoutWithoutHeader(src) {
  return String(src).replace(/^[ \t]*import Header from ['"]\.\/Header['"];?[ \t]*\r?\n/m, '').replace(/^[ \t]*<Header\s*\/>[ \t]*\r?\n/m, '');
}

/** Paths del primer build que la ficha dispensa (para el guard del plan). */
export function chromePathsSkipped(designMd) {
  const c = sheetChrome(designMd);
  return [c.noHeader && 'src/components/layout/Header.tsx', c.noFooter && 'src/components/layout/Footer.tsx'].filter(Boolean);
}

/** Bloque para el contexto de diseño: lo que no se reescribe ('' sin ficha o sin textos exactos). */
export function exactTextsNote(designMd) {
  const texts = exactTexts(designMd);
  if (texts.length === 0) return '';
  return ['EXACT TEXTS — approved by the client in the project sheet. Copy each one character for character where it belongs; never reword, shorten, translate or "improve" them:',
    ...texts.map((t) => `- ${t}`)].join('\n');
}
