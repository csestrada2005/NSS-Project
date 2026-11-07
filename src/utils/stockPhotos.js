// Fotos de banco (2026-11-07): sin fotos del cliente, Wyrd pregunta «¿usar fotos de Unsplash?». Misma ruta que formDestination.js:
// pregunta fija → su respuesta deja la línea «Stock photos:» en DESIGN.md → el código la lee para buscar (o no) en el banco.

export const STOCK_LINE = 'Stock photos:';

const SPANISH = /[áéíóúñ¿¡]|\b(quiero|para|una?|con|el|la|los|las|de|mi|que)\b/i;

/** Sólo se pregunta cuando el cliente no subió ninguna foto. */
export const needsStockQuestion = (photos) => (photos?.length ?? 0) === 0;

/** La pregunta fija (la primera opción es la recomendada). Va en el idioma del pedido. */
export function stockQuestion(prompt) {
  return SPANISH.test(String(prompt ?? ''))
    ? { id: 'stock', stock: true, q: 'Para el desarrollo, ¿quieres usar fotos de Unsplash?', why: 'Define si el sitio lleva fotos de banco o se arma sin ellas.',
        options: ['Sí, usar fotos de Unsplash', 'No, sin fotos de banco'] }
    : { id: 'stock', stock: true, q: 'For the build, do you want to use Unsplash photos?', why: 'Decides whether the site uses stock photos or is built without them.',
        options: ['Yes, use Unsplash photos', 'No, no stock photos'] };
}

/** 'no' si la respuesta empieza por una negación; lo demás (incluido lo escrito a mano) cuenta como sí. */
export const classifyStockAnswer = (answer) => (/^\s*(no\b|sin\b|without\b|don'?t\b)/i.test(String(answer ?? '')) ? 'no' : 'yes');

/** Lo que quedó en DESIGN.md, o null si no se preguntó (proyectos viejos y con fotos del cliente: nada cambia). */
export function stockPhotosOf(designMd) {
  const m = new RegExp(`^\\s*-\\s*${STOCK_LINE}\\s*(yes|no)\\b`, 'im').exec(String(designMd ?? ''));
  return m ? m[1].toLowerCase() : null;
}

/** ¿Se puede buscar en el banco? Sólo un «no» explícito lo impide. */
export const stockAllowed = (owner) => !(owner ?? []).some((a) => a.stock && classifyStockAnswer(a.answer) === 'no');
