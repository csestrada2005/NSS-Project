/** Type surface for src/utils/accessLinks.js (plain JS so node tests import it). 2026-10-20. */
export function ensureAccessLinks(
  files: Map<string, string>,
  roles: { admin: boolean; cliente: boolean; roles?: boolean; dropAdmin?: boolean },
): { files: Map<string, string>; added: string[]; missed: string[]; langFallback: boolean; dropped: boolean; adminOnly: boolean };
export function withLinkImport(src: string): string;
export function addMenuLink(src: string, text: string, to: string): string | null;
