/** Type surface for src/utils/wiringCheck.js (plain JS so node tests import it). 2026-10-27. */
export function labelOfRoute(route: string): string;
export function linkedRoutes(files: Map<string, string>): Set<string>;
export function connectOrphans(
  files: Map<string, string>,
  routes: { route: string; file: string; access: string; redirect?: boolean }[],
): { files: Map<string, string>; linked: { route: string; label: string; in: string }[]; missed: string[] };
