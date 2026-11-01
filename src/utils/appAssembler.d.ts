/** Type surface for src/utils/appAssembler.js (plain JS so node tests import it). 2026-10-20. */
export type PageAccess = 'public' | 'admin' | 'cliente';
/** Lo que guarda el manifiesto por página: un texto, una lista, o `{ routes, access }`. */
export type DeclaredRoute = string | string[] | { routes?: string[]; route?: string; access?: PageAccess };
export type DeclaredRoutes = Record<string, DeclaredRoute>;
export function routeSegment(base: string): string;
export function pageTitle(file: string): string;
export function panelRouteExists(appSource: string | undefined): boolean;
export function normalizeDeclared(value: unknown): { routes: string[]; access: PageAccess | null };
export function isValidRoute(route: string, access?: PageAccess | null): boolean;
/** Ruta pública de una página: la que declaró el plan si es válida; si no, la del nombre del archivo (sin el sufijo Page). */
export function pageRouteFor(file: string, declared?: DeclaredRoutes): string;
/** Todas las rutas de una página (las declaradas válidas, o la de respaldo). */
export function routesForFile(file: string, declared?: DeclaredRoutes): string[];
/** El bloque "SITE ROUTES" para los pasos del Implementer. */
export function siteRoutesNote(entries: { route: string; file: string; access?: string }[]): string;
export interface AssembledRoute { route: string; file: string; access: PageAccess; redirect?: boolean }
export interface SkippedPage { file: string; reason: 'sin-export-default' | 'ruta-repetida' | 'panel-sin-cuentas' }
export function assembleApp(
  files: Map<string, string>,
  opts: { accounts: boolean; routes?: DeclaredRoutes },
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
export function roleSegment(rol: string): string;
