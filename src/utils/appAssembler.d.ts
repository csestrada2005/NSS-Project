/** Type surface for src/utils/appAssembler.js (plain JS so node tests import it). 2026-10-20. */
export function routeSegment(base: string): string;
export function pageTitle(file: string): string;
export interface AssembledRoute { route: string; file: string }
export interface SkippedPage { file: string; reason: 'sin-export-default' | 'ruta-repetida' | 'panel-sin-cuentas' }
export function assembleApp(
  files: Map<string, string>,
  opts: { accounts: boolean },
): { code: string; routes: AssembledRoute[]; skipped: SkippedPage[] };
export function findBrokenLinks(
  files: Map<string, string>,
  routes: { route: string }[],
): { file: string; target: string; path: string; fix: string | null }[];
export function repairLinks(
  files: Map<string, string>,
  routes: { route: string }[],
): { files: Map<string, string>; removed: string[]; fixed: string[] };
