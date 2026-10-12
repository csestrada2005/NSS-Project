// ---------------------------------------------------------------------------
// siteDataFiles — al CONTESTAR con un documento de por medio, la IA ve los
// cajones de datos del sitio (src/data/) para comparar sola (2026-10-12).
// "¿Están bien los precios con el PDF?" traía el PDF pero no pricing.ts: la
// respuesta sólo recibía 2 archivos elegidos por palabras ("precios" no se
// parece a "pricing") y terminaba pidiendo a Samuel que comparara él.
// ---------------------------------------------------------------------------

export const MAX_DATA_FILE_CHARS_EACH = 8000;
export const MAX_DATA_FILES_TOTAL_CHARS = 20000;

const DATA_FILE = /^src\/data\/[^/]+\.(ts|tsx|js|jsx|json)$/;

/**
 * Nota con los archivos de datos del sitio (site.ts primero), recortada por
 * tamaño. '' si el proyecto no tiene src/data/.
 * @param {Map<string, string>} files
 * @returns {{ note: string, paths: string[] }}
 */
export function buildSiteDataNote(files) {
  const paths = [...(files ?? new Map()).keys()]
    .filter((p) => DATA_FILE.test(p))
    .sort((a, b) => (a === 'src/data/site.ts' ? -1 : b === 'src/data/site.ts' ? 1 : a.localeCompare(b)));
  let budget = MAX_DATA_FILES_TOTAL_CHARS;
  const blocks = [];
  const used = [];
  for (const path of paths) {
    if (budget <= 0) break;
    const content = String(files.get(path) ?? '');
    if (!content.trim()) continue;
    const text = content.slice(0, Math.min(MAX_DATA_FILE_CHARS_EACH, budget));
    budget -= text.length;
    const cut = text.length < content.length ? ' (TRUNCATED)' : '';
    blocks.push(`--- FILE: ${path}${cut} ---\n${text}`);
    used.push(path);
  }
  if (blocks.length === 0) return { note: '', paths: [] };
  return {
    note: [
      'SITE DATA FILES (what the live site shows; compare the document against these yourself and ' +
        'answer yes/no, listing each difference as "site: X · document: Y" — never ask the user to compare):',
      ...blocks,
    ].join('\n'),
    paths: used,
  };
}
