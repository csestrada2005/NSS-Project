/** Type surface for src/utils/accessLinks.js (plain JS so node tests import it). 2026-10-20. */
export function ensureAccessLinks(
  files: Map<string, string>,
  roles: { admin: boolean; cliente: boolean; dropAdmin?: boolean },
): { files: Map<string, string>; added: string[]; missed: string[]; langFallback: boolean; dropped: boolean };
