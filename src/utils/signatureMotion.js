/**
 * signatureMotion — la firma con movimiento la elige el CÓDIGO (6E · E-D, 2026-10-31). Sin IA.
 *
 * La composición ya apunta a un archivo del cliente («comes from: ilustración linea-de-vida.webp»). Aquí se mira su forma:
 *  - proporción de 4:1 o más → firma/LineReveal (se revela de izquierda a derecha al entrar en pantalla);
 *  - cualquier otra (una foto 3:2, un cuadrado) → queda estática, como hoy;
 *  - SVG con trazos (su texto lo lee el navegador al subirlo): firma/StrokeDraw + el componente SignatureArt que escribe Wyrd (svgSignature.js).
 * Los puntos tocables solo salen si el lector de la imagen devolvió posiciones (línea «POINTS:») Y hay un bloque repetido con los mismos
 * elementos. Nunca adivinados.
 */

import { signatureArtFile, SIGNATURE_ART_PATH } from './svgSignature.js';

export const MOTION_MIN_RATIO = 4;

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * La línea «POINTS: Salud@12,50; Auto@50,48» del lector → [{ label, x, y }]. Solo coordenadas en 0–100; lo demás se descarta.
 * @param {string | undefined} text
 */
export function pointsFromReading(text) {
  const line = /^POINTS:\s*(.+)$/im.exec(String(text ?? ''))?.[1];
  if (!line) return [];
  const out = [];
  for (const part of line.split(';')) {
    const m = /^\s*(.+?)\s*@\s*(\d{1,3}(?:\.\d+)?)\s*,\s*(\d{1,3}(?:\.\d+)?)\s*$/.exec(part);
    if (!m) continue;
    const x = Number(m[2]);
    const y = Number(m[3]);
    if (x < 0 || x > 100 || y < 0 || y > 100) continue;
    out.push({ label: m[1].trim().slice(0, 60), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  }
  return out.slice(0, 12);
}

/** El archivo del cliente que la firma nombra en su «source» (por nombre, con o sin extensión). */
export function uploadForSource(source, uploads) {
  const s = fold(source);
  if (!s) return null;
  let best = null;
  for (const u of uploads ?? []) {
    const name = fold(String(u.name ?? '').replace(/\.[a-z0-9]+$/i, ''));
    if (name.length >= 3 && s.includes(name) && (!best || name.length > best.len)) best = { u, len: name.length };
  }
  return best?.u ?? null;
}

/**
 * Los puntos que sí se pueden usar: cada etiqueta debe ser un elemento del bloque repetido (mismo título) y deben ser 3 o más.
 * @returns {{ x: number, y: number, label: string, href: string }[]}
 */
export function usablePoints(points, blocks) {
  const items = blocks?.[0]?.items;
  if (!Array.isArray(items) || !Array.isArray(points) || points.length < 3) return [];
  const matched = [];
  for (const p of points) {
    const item = items.find((it, i) => { const t = fold(it.titulo); const l = fold(p.label); return t && l && (t === l || t.includes(l) || l.includes(t)); });
    if (!item) return []; // un punto que no es de ningún elemento: ninguno se usa (nunca a medias)
    const idx = items.indexOf(item);
    matched.push({ x: p.x, y: p.y, label: item.titulo, href: `#${blocks[0].slug}-${idx + 1}` });
  }
  return matched;
}

/**
 * @param {{ idea: string, source: string, kit_piece: string | null } | null | undefined} signature
 * @param {{ name: string, url: string, width?: number | null, height?: number | null, points?: any[] }[]} uploads
 * @param {object[] | undefined} blocks bloques repetidos (E-C)
 * @returns {null | { piece: 'firma/LineReveal', url: string, name: string, ratio: number, points: object[] }}
 */
export function chooseSignatureMotion(signature, uploads, blocks) {
  if (!signature) return null;
  const up = uploadForSource(signature.source, uploads);
  if (!up) return null;
  // SVG con trazos: el navegador leyó su texto al subirlo y Wyrd lo vuelve el componente SignatureArt; StrokeDraw dibuja los trazos.
  if (/\.svg$/i.test(String(up.name))) {
    const art = up.svg ? signatureArtFile(up.svg) : null;
    return art ? { piece: 'firma/StrokeDraw', url: up.url, name: up.name, ratio: 0, points: [], component: art } : null;
  }
  if (!up.width || !up.height) return null;
  const ratio = up.width / up.height;
  if (ratio < MOTION_MIN_RATIO) return null;
  return { piece: 'firma/LineReveal', url: up.url, name: up.name, ratio: Math.round(ratio * 10) / 10, points: usablePoints(up.points, blocks) };
}

/** La composición con la pieza de movimiento declarada (o sin cambios si la firma no es una imagen ancha). */
export function withSignatureMotion(composition, uploads, blocks) {
  const motion = chooseSignatureMotion(composition?.signature, uploads, blocks);
  if (!motion) return { composition, motion: null };
  return {
    composition: { ...composition, signature: { ...composition.signature, kit_piece: motion.piece, file: motion.url, points: motion.points, ...(motion.component ? { component: SIGNATURE_ART_PATH } : {}) } },
    motion,
  };
}
