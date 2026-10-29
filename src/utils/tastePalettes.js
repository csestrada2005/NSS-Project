// 6D-L1/U1: sugerencia de paletas para Nuevo proyecto desde las 56 de Taste Skill (src/data/taste, MIT).
// Sin giro y sin llamada a la IA: palabras del pedido → etiquetas de ánimo → 3 paletas al azar entre las que encajan.
// Devuelve la misma forma que devolvía suggestPalettes, para no tocar la pantalla de colores ni el brief.
import PALETTES from '../data/taste/palettes.js';

// Etiquetas de ánimo de Taste → palabras del pedido (sin acentos). El sector es solo una pista: sumar puntos, nunca excluir.
const MOOD_WORDS = {
  earth: ['panaderia', 'pan', 'cafe', 'cafeteria', 'artesanal', 'artesanias', 'ceramica', 'yoga', 'spa', 'natural', 'organico', 'huerto', 'bakery', 'coffee', 'handmade', 'restaurante', 'restaurant', 'comida', 'cocina', 'taqueria', 'pizzeria'],
  'dark-neutral': ['bar', 'nocturno', 'cine', 'musica', 'lujo', 'joyeria', 'club', 'cocteles', 'jazz', 'cinema', 'luxury', 'night'],
  'pastel-fields': ['ninos', 'infantil', 'boda', 'bodas', 'flores', 'floreria', 'dulces', 'reposteria', 'pasteleria', 'bebe', 'kids', 'wedding', 'candy', 'guarderia'],
  'flat-loud': ['skate', 'streetwear', 'vapes', 'vape', 'tatuajes', 'festival', 'urbano', 'gimnasio', 'gym', 'fitness', 'deporte', 'street', 'tattoo'],
  'mono-accent': ['tecnologia', 'software', 'abogado', 'abogados', 'despacho', 'finanzas', 'consultoria', 'clinica', 'dental', 'dentista', 'medico', 'contador', 'startup', 'saas', 'legal'],
  'photographic-neutral': ['fotografia', 'viajes', 'viaje', 'arquitectura', 'galeria', 'hotel', 'expedicion', 'turismo', 'photography', 'travel', 'estudio'],
  'single-field': ['marca', 'campana', 'lanzamiento', 'producto', 'coleccion', 'brand'],
  'two-tone': ['educacion', 'escuela', 'curso', 'academia', 'fundacion', 'asociacion', 'ong'],
  'light-neutral': ['limpieza', 'salud', 'bienestar', 'belleza', 'estetica', 'salon', 'pilates'],
};

const norm = (s) => (typeof s === 'string' ? s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') : '');

/** Puntos por etiqueta según las palabras COMPLETAS del pedido. */
export function moodScores(prompt) {
  const words = new Set(norm(prompt).split(/[^a-z0-9]+/).filter(Boolean));
  const scores = {};
  for (const [tag, list] of Object.entries(MOOD_WORDS)) {
    const n = list.filter((w) => words.has(w)).length;
    if (n > 0) scores[tag] = n;
  }
  return scores;
}

/** Paleta de Taste → colores de marca de Wyrd (principal y acento = el acento de Taste; secundario = la tinta). */
const toWyrd = (p) => ({
  primary: p.colors.accent, secondary: p.colors.ink, accent: p.colors.accent,
  background: p.colors.bg, foreground: p.colors.ink, muted: p.colors.muted,
});

/**
 * @param {string} promptText
 * @param {number} [limit]
 * @param {() => number} [random] inyectable para las pruebas
 */
export function suggestTastePalettes(promptText, limit = 3, random = Math.random) {
  if (!norm(promptText).trim()) return [];
  const scores = moodScores(promptText);
  const hot = new Set(Object.keys(scores));
  const fit = PALETTES.filter((p) => p.tags.some((t) => hot.has(t)));
  // Sin ánimo claro, o con muy pocas que encajan, se completa con todo el catálogo: siempre hay 3 y varían.
  const pool = fit.length >= limit ? fit : [...fit, ...PALETTES.filter((p) => !fit.includes(p))];
  const shuffled = pool.map((p, i) => ({ p, k: i < fit.length ? random() : 1 + random() })).sort((a, b) => a.k - b.k);
  return shuffled.slice(0, limit).map(({ p }) => ({
    productType: p.name,
    notes: p.note,
    colors: toWyrd(p),
    score: Math.max(0, ...p.tags.map((t) => scores[t] ?? 0)),
  }));
}
