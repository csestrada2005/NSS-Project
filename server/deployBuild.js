// ---------------------------------------------------------------------------
// deployBuild — cómo se construye un sitio al publicar (2026-10-18, Samuel).
//
// Lo publicado es exactamente lo que el usuario aprobó en la vista previa: la
// vista previa se construye sin revisar tipos (esbuild), así que Vercel también
// (`vite build`). La revisión de tipos sigue corriendo DESPUÉS de construir
// (`tsc -b`, el mismo veredicto de antes) pero no detiene la publicación: sólo
// deja la cuenta en el log de Render, para saber si los errores son raros o
// frecuentes. Nota: en estos proyectos `tsc --noEmit` a secas no revisa nada
// (tsconfig.json trae "files": [] y referencias); por eso `tsc -b`.
// ---------------------------------------------------------------------------
import { SITE_JSON, SITE_FACT, SITE_FACT_TSX, parseSiteData } from '../src/utils/siteData.js';

export const TYPES_MARKER = '[wyrd] revisión de tipos con errores (no bloquea)';

export const DEPLOY_BUILD_COMMAND = `vite build && { tsc -b --pretty false || echo "${TYPES_MARKER}"; }`;

/**
 * SiteFact.tsx es de Wyrd y se regenera de site.json en cada edición con IA;
 * al publicar se usa la versión actual (un proyecto viejo no espera a su
 * siguiente edición para recibir un arreglo de la pieza).
 * @param {Record<string, string>} files
 */
export function withCurrentSiteFact(files) {
  if (typeof files?.[SITE_FACT] !== 'string' || !parseSiteData(files[SITE_JSON])) return files;
  if (files[SITE_FACT] === SITE_FACT_TSX) return files;
  return { ...files, [SITE_FACT]: SITE_FACT_TSX };
}

/** Línea de Render con la métrica de tipos de una publicación ya hecha. */
export function describeTypeMetric(projectId, { status, events, typeErrors, error }) {
  const head = `[deploy] tipos (no bloquea) ${projectId}: ${typeErrors.length} errores`;
  if (error || !events) return `${head} — log no disponible (status ${status ?? '—'}${error ? `, ${error}` : ''})`;
  const sample = typeErrors.slice(0, 3).map((e) => `${e.file}:${e.line} TS${e.code}`).join(' · ');
  return sample ? `${head} · ${sample}` : head;
}
