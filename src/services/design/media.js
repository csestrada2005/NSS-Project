/**
 * Cómo se muestra un objeto en el sitio (bloque de objetos visuales, 2026-10-15).
 *
 * Es un DATO: cada medio declara su prioridad, dónde aplica, su costo de
 * rendimiento, lo que necesita y la regla que recibe la IA. El planificador
 * elige un medio por objeto y Wyrd lo valida; si la condición no se cumple,
 * baja al siguiente medio disponible (en este orden). El 3D será una fila más.
 *
 * Nunca: dibujar objetos con divs vacíos de tamaño y color fijos ("cajitas").
 */

import { DIRECTIONS, CURRENT_VERSION } from './directions.js';

export const MEDIA = [
  {
    id: 'photo', priority: 1, directions: 'all', perfCost: 'medium', available: true,
    needs: 'search',
    rule: 'A real photo of the object (stock or the client\'s), shown with BrandPhoto so it gets the direction\'s treatment.',
  },
  {
    id: 'device-frame', priority: 2, directions: 'all', perfCost: 'low', available: true,
    needs: 'screenshots',
    rule: 'A REAL screenshot uploaded by the client (role "screenshot" in DESIGN.md) inside DeviceFrame. Never an invented interface: DeviceFrame only takes an image.',
  },
  {
    id: 'product-illustration', priority: 3, directions: 'all', perfCost: 'low', available: true,
    needs: 'digital-product',
    rule: 'ProductIllustration (kit): a STYLIZED piece of the client\'s own digital product (notification, scan frame, payment card). Only features the client stated (DESIGN.md "Product features"); simple shapes, no realistic data (no card digits, names or exact amounts). It is an illustration, never presented as a screenshot.',
  },
  {
    id: 'tell', priority: 4, directions: 'all', perfCost: 'none', available: true,
    needs: null,
    rule: 'Tell it without showing it: giant typography, a state, or a one-line Notice ("Barrier opening"). Never a full invented app screen.',
  },
  {
    id: 'icon', priority: 5, directions: 'all', perfCost: 'none', available: true,
    needs: null,
    rule: 'One lucide-react icon, sized with intent (not decoration).',
  },
  {
    id: 'svg-trace', priority: 6, directions: 'all', perfCost: 'low', available: false,
    needs: 'image',
    rule: 'An SVG traced from a real image (not available yet).',
  },
  {
    id: 'svg-illustration', priority: 7, directions: ['editorial-serif', 'dark-cinematic', 'soft-organic', 'bold-geometric', 'warm-institutional'], perfCost: 'medium', available: true,
    needs: null,
    rule: 'LAST RESORT. A hand-written SVG: real proportions of the object, 2-3 tones of the brand colors (hsl(var(--brand-*))), light from ONE side, consistent stroke, simple silhouette; no gradients mesh, no tiny details.',
  },
];

/** Tope de búsquedas de fotos de objetos por sitio (cada una suma tiempo). */
export const MAX_OBJECT_SEARCHES = 4;
/** Fotos que se piden por objeto. */
export const PHOTOS_PER_OBJECT = 3;

export const NEVER_MEDIUM = 'Never draw objects with sized, colored empty divs ("boxes"); never present an invented interface as a screenshot (product illustrations only through ProductIllustration, with the features the client stated).';

/**
 * Medios que aplican a una dirección, en su orden. En un contexto (p. ej.
 * "scene") la dirección puede declarar su propio orden en el catálogo
 * (`mediaOrder`); los medios que no nombra van después, por prioridad.
 */
export function mediaFor(direction, context) {
  const list = MEDIA
    .filter((m) => m.available && (m.directions === 'all' || m.directions.includes(direction)))
    .sort((a, b) => a.priority - b.priority);
  const order = DIRECTIONS[direction]?.versions[CURRENT_VERSION]?.mediaOrder?.[context];
  if (!order) return list;
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length + list.findIndex((m) => m.id === id));
  return [...list].sort((a, b) => rank(a.id) - rank(b.id));
}
