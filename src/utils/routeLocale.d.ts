/** Type surface for src/utils/routeLocale.js (plain JS so node tests import it). 2026-10-21. */
export function siteLangOf(files: Map<string, string> | undefined | null): { lang: 'es' | 'en'; fallback: boolean };
export function localizeRoute(route: string, lang: 'es' | 'en'): { route: string; changed: boolean; known: boolean };
export function planRouteRenames(
  routes: { route: string; access?: string; redirect?: unknown }[],
  lang: 'es' | 'en',
): { renames: { from: string; to: string }[]; unknown: string[] };
export function linkFixesForRenames(
  files: Map<string, string>,
  renames: { from: string; to: string }[],
): { file: string; start: number; body: string; to: string; why: string }[];
