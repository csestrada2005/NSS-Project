/**
 * configStepGuard — el plan no toca archivos de configuración que nadie pidió
 * (2026-10-13, Calidad de la IA, bloque 3). Sin modelo, sin red.
 *
 * La regla del Architect ("Do not modify package.json, vite.config.ts…") ya
 * existía y la IA tocó package.json igual. Una regla en un prompt es una
 * petición, no una garantía (mismo razonamiento que planGuard.js).
 *
 * - package.json: siempre fuera. La auditoría de dependencias del orquestador
 *   lo mantiene sola con lo que el código importa; un paso de la IA sobra.
 * - vite.config.* y tsconfig*.json: fuera salvo que el pedido del usuario
 *   nombre ese archivo o la configuración del build.
 *
 * Los `requires_steps` que apuntaban a un paso quitado se limpian.
 */

import { SITE_DATA_FILES } from './siteData.js';
import { isModulePath } from '../services/modules/catalog.js';

const VITE_TS = /^(vite\.config\.(ts|js|mjs)|tsconfig(\.[\w-]+)?\.json)$/;
// 2026-10-19 (Samuel): Tailwind 4 lo ignora; los colores, esquinas y sombras están en src/theme.css.
const TAILWIND_CONFIG = /^tailwind(css)?\.config\.(js|cjs|mjs|ts)$/;
const ASKED_FOR_CONFIG = /(vite|tsconfig|typescript config|build config|configuraci[oó]n del build)/i;

/**
 * @param {{ order: number, file_path: string, requires_steps: number[] }[]} steps
 * @param {string} userRequest
 * @returns {{ steps: any[], dropped: string[] }}
 */
export function dropConfigSteps(steps, userRequest = '', opts = {}) {
  const asked = ASKED_FOR_CONFIG.test(String(userRequest ?? ''));
  const dropped = [];
  const droppedOrders = new Set();
  const kept = [];
  for (const s of steps ?? []) {
    const p = String(s.file_path ?? '').trim().replace(/^\.?\//, '');
    // src/kits/manifest.json (2026-10-14): sólo lo escribe Wyrd (kitMaterialize).
    // src/theme.css (2026-10-15): se genera desde DESIGN.md (withDesignTheme).
    // Datos del negocio (K2, 2026-10-16): site.json lo escribe Wyrd; site.ts y
    // SiteFact.tsx se generan de él (withSiteData). Sólo en proyectos con site.json.
    // Módulos de infraestructura (2026-10-20): sus archivos, su SQL y su manifiesto sólo los escribe Wyrd.
    // src/App.tsx (Bloque B, 2026-10-20): en un proyecto armado por Wyrd lo escribe appAssembler.js.
    if ((opts.wyrdApp && p === 'src/App.tsx') || p === 'package.json' || p === 'src/kits/manifest.json' || p === 'src/theme.css' || TAILWIND_CONFIG.test(p) || isModulePath(p) ||
        (opts.siteData && SITE_DATA_FILES.includes(p)) || (VITE_TS.test(p) && !asked)) {
      dropped.push(p);
      droppedOrders.add(s.order);
      continue;
    }
    kept.push(s);
  }
  if (dropped.length === 0) return { steps: kept, dropped };
  return {
    steps: kept.map((s) => ({ ...s, requires_steps: (s.requires_steps ?? []).filter((o) => !droppedOrders.has(o)) })),
    dropped,
  };
}
