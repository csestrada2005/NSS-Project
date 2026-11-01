// R2 · D3 (2026-10-28): revisión de datos con IA. Al terminar una generación, una llamada chica mira cada frase del texto del sitio
// y reescribe la que afirme un dato que ni el pedido ni el material dieron (origen, fundadores, tallas, materiales, coberturas…).
// Este archivo es la parte sin IA: qué frases se mandan, cómo se lee la respuesta y cómo se aplica; todo se valida antes de tocar código.
import { visibleTexts, unstatedClaims } from './siteContent.js';

export const MAX_REVIEW_ITEMS = 60;
export const MAX_REVIEW_CHARS = 7000;
const MIN_SENTENCE = 30;
const REVIEWED_PATH = /^src\/(components\/sections|pages)\/.+\.(tsx|jsx)$/;

/** Frases del texto visible de los archivos escritos en este pedido: cortas no (títulos, botones), duplicadas no. */
export function collectReviewItems(written) {
  const items = [];
  const seen = new Set();
  let chars = 0;
  for (const [path, src] of written) {
    if (!REVIEWED_PATH.test(path) || typeof src !== 'string') continue;
    for (const v of visibleTexts(src)) {
      const text = v.text;
      if (text.length < MIN_SENTENCE || !/\s/.test(text) || /[{}<>`]/.test(text) || seen.has(text)) continue;
      if (items.length >= MAX_REVIEW_ITEMS || chars + text.length > MAX_REVIEW_CHARS) return items;
      seen.add(text);
      chars += text.length;
      items.push({ id: `t${items.length + 1}`, path, text });
    }
  }
  return items;
}

const squash = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * 6E-F · Y3: una frase que ya está LITERAL en el material (o en los textos exactos de la ficha, que viajan en la misma fuente) no se revisa:
 * está respaldada por definición, y reescribirla cambia el texto que el cliente aprobó. Se compara sin mayúsculas, acentos ni signos.
 * @param {{ id: string, path: string, text: string }[]} items
 * @param {string} source todo lo que dijo el dueño (pedido, documentos, ficha), sin recortar
 * @returns {{ id: string, path: string, text: string }[]}
 */
export function dropLiteralSentences(items, source) {
  const hay = ` ${squash(source)} `;
  return items.filter((i) => {
    const t = squash(i.text);
    return !t || !hay.includes(` ${t} `);
  });
}

/** Lo que se le pide a la IA: las frases numeradas. */
export function reviewListing(items) {
  return items.map((i) => `${i.id}: ${i.text}`).join('\n');
}

/**
 * Lee la respuesta ({"t3": "frase nueva"}) y se queda sólo con lo seguro: id que existe, texto distinto, del mismo tamaño aproximado, sin
 * marcas de código y sin una afirmación que el pedido no respalde (la lista de CLAIMS sigue vigilando).
 * @returns {{ id: string, replacement: string }[]}
 */
export function parseReviewReply(raw, items, stated = []) {
  const s = String(raw ?? '');
  let json;
  try { json = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch { return []; }
  if (!json || typeof json !== 'object') return [];
  const out = [];
  for (const item of items) {
    const r = json[item.id];
    if (typeof r !== 'string') continue;
    const replacement = r.trim();
    if (!replacement || replacement === item.text) continue;
    if (/[{}<>`\n]/.test(replacement)) continue;
    // Una comilla o barra nueva podría romper la cadena de código donde vive la frase.
    if (['"', "'", '\\'].some((c) => replacement.includes(c) && !item.text.includes(c))) continue;
    if (replacement.length > item.text.length * 1.3 + 20 || replacement.length < item.text.length * 0.3) continue;
    if (unstatedClaims(replacement, stated).length > 0) continue;
    out.push({ id: item.id, replacement });
  }
  return out;
}

/** Cambia cada frase por la nueva, sólo si sigue idéntica en el archivo. @returns {{ files: Map<string,string>, changed: {path:string, from:string, to:string}[] }} */
export function applyReview(written, items, replacements) {
  const files = new Map();
  const changed = [];
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const r of replacements) {
    const item = byId.get(r.id);
    if (!item) continue;
    const src = files.get(item.path) ?? written.get(item.path);
    if (typeof src !== 'string') continue;
    const at = src.indexOf(item.text);
    if (at < 0) continue;
    files.set(item.path, src.slice(0, at) + r.replacement + src.slice(at + item.text.length));
    changed.push({ path: item.path, from: item.text, to: r.replacement });
  }
  return { files, changed };
}
