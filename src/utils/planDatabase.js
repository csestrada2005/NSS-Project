/**
 * planDatabase — ¿este plan necesita la base de datos del proyecto? (2026-10-12)
 *
 * Antes ningún botón creaba la base: un proyecto nuevo con login y tablas
 * (clínica dental ae73ed0b) terminaba con las funciones sin desplegar
 * (NO_PROJECT_DB) y la migración sin poder aplicarse. Ahora, si el plan escribe
 * una migración o una función del servidor, Wyrd crea la base mientras construye.
 * Sólo esos proyectos la reciben: cada base cuesta al mes.
 *
 * Plain JS para `node --test`. Tipado en planDatabase.d.ts.
 */

import { isMigrationPath } from './migrationPath.js';
import { normalizePlanPath } from './planGuard.js';

/**
 * @param {unknown} steps
 * @returns {boolean}
 */
export function planNeedsDatabase(steps) {
  if (!Array.isArray(steps)) return false;
  return steps.some((step) => {
    if (step === null || typeof step !== 'object' || step.action === 'delete') return false;
    const path = normalizePlanPath(step.file_path);
    return isMigrationPath(path) || path.startsWith('supabase/functions/');
  });
}
