/**
 * Foto del hero (2026-10-18, check de 48516d06): la foto 1 del grupo es el hero
 * exclusivo, y era simplemente la primera que devolvió Unsplash. Con la búsqueda
 * "conchas mexicanas recién horneadas" salió "people standing near red concrete
 * building" — bailarines en Mérida para una panadería. Sin IA: va al frente la
 * primera foto cuya descripción comparte una palabra con lo que se buscó; si
 * ninguna comparte nada, el orden no cambia.
 */

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const STOP = new Set(['with', 'from', 'that', 'this', 'into', 'over', 'near', 'some', 'para', 'como', 'recien', 'hecho', 'hecha', 'closeup', 'close', 'photo', 'image']);
const stems = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 5));

/**
 * @template {{ description?: string, description_fallback?: boolean }} T
 * @param {T[]} pool
 * @param {string[]} keywords
 * @returns {T[]}
 */
export function orderPoolForHero(pool, keywords) {
  if (!Array.isArray(pool) || pool.length < 2) return pool;
  const wanted = new Set((keywords ?? []).flatMap(stems));
  if (wanted.size === 0) return pool;
  const i = pool.findIndex((p) => !p.description_fallback && stems(p.description).some((w) => wanted.has(w)));
  if (i <= 0) return pool;
  return [pool[i], ...pool.slice(0, i), ...pool.slice(i + 1)];
}

/** ¿La búsqueda parece no estar en inglés? (acentos, ñ o palabras de unión en español) */
export function looksSpanish(keyword) {
  const k = String(keyword ?? '').toLowerCase();
  return /[áéíóúñ¿¡]/.test(k) || /\b(de|del|con|para|y|el|la|los|las|recien|hecho|hecha|mexicanas?|panaderia)\b/.test(norm(k));
}
