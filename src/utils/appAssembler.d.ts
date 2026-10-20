/** Type surface for src/utils/appAssembler.js (plain JS so node tests import it). 2026-10-20. */
export function routeSegment(base: string): string;
export function pageTitle(file: string): string;
/** Ruta de una página: la que declaró el plan si es válida; si no, la del nombre del archivo (sin el sufijo Page). */
export function pageRouteFor(file: string, declared?: Record<string, string>): string;
export interface AssembledRoute { route: string; file: string }
export interface SkippedPage { file: string; reason: 'sin-export-default' | 'ruta-repetida' | 'panel-sin-cuentas' }
export function assembleApp(
  files: Map<string, string>,
  opts: { accounts: boolean; routes?: Record<string, string> },
): { code: string; routes: AssembledRoute[]; skipped: SkippedPage[] };
export function findBrokenLinks(
  files: Map<string, string>,
  routes: { route: string }[],
): { file: string; target: string; path: string; fix: string | null }[];
export function repairLinks(
  files: Map<string, string>,
  routes: { route: string }[],
  failedRoutes?: string[],
): { files: Map<string, string>; removed: string[]; fixed: string[]; unresolved: { file: string; target: string }[] };
