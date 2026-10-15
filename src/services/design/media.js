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
    id: 'tell', priority: 3, directions: 'all', perfCost: 'none', available: true,
    needs: null,
    rule: 'Tell it without showing it: giant typography, a state, or a one-line Notice ("Barrier opening"). Never a full invented app screen.',
  },
  {
    id: 'icon', priority: 4, directions: 'all', perfCost: 'none', available: true,
    needs: null,
    rule: 'One lucide-react icon, sized with intent (not decoration).',
  },
  {
    id: 'svg-trace', priority: 5, directions: 'all', perfCost: 'low', available: false,
    needs: 'image',
    rule: 'An SVG traced from a real image (not available yet).',
  },
  {
    id: 'svg-illustration', priority: 6, directions: ['editorial-serif', 'dark-cinematic', 'soft-organic', 'bold-geometric'], perfCost: 'medium', available: true,
    needs: null,
    rule: 'LAST RESORT. A hand-written SVG: real proportions of the object, 2-3 tones of the brand colors (hsl(var(--brand-*))), light from ONE side, consistent stroke, simple silhouette; no gradients mesh, no tiny details.',
  },
];

/** Tope de búsquedas de fotos de objetos por sitio (cada una suma tiempo). */
export const MAX_OBJECT_SEARCHES = 4;
/** Fotos que se piden por objeto. */
export const PHOTOS_PER_OBJECT = 3;

export const NEVER_MEDIUM = 'Never draw objects with sized, colored empty divs ("boxes"), and never invent an app interface.';

/** Medios en orden de prioridad que aplican a una dirección. */
export function mediaFor(direction) {
  return MEDIA
    .filter((m) => m.available && (m.directions === 'all' || m.directions.includes(direction)))
    .sort((a, b) => a.priority - b.priority);
}
