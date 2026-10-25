/** Type surface for src/utils/fixLead.js (pista para «arregla x», 2026-10-25). */
export function findFixLead(
  input: string,
  files: Map<string, string>,
  chatHistory?: Array<{ role: string; content: string }>,
): { note: string; hits: { path: string; line: number }[]; tables: string[] } | null;
