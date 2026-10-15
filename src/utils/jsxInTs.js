/**
 * JSX en un archivo .ts (2026-10-16, Raw Paw dcbe7f7d): la IA escribió el
 * carrito con su <CartContext.Provider value=…> en `src/lib/cart.ts`; esbuild
 * no acepta JSX en .ts ("Expected ">" but found "value"), la reparación con IA
 * reescribía el contenido sin poder cambiar la extensión y la generación entera
 * se perdió. Arreglo sin IA: renombrar a .tsx. Los imports del proyecto van sin
 * extensión ('@/lib/cart'), así que siguen resolviendo.
 *
 * Sólo archivos NUEVOS de este pedido (un .ts que ya existía puede tener otros
 * dueños; ése sigue el camino normal).
 */

// Señales que sólo da JSX: etiqueta de cierre, fragmento o etiqueta que se cierra sola.
const JSX_RE = /<\/[A-Za-z>]|<>|<[A-Za-z][\w.]*(?:\s[^<>]*)?\/>/;
// Lo que dice esbuild cuando encuentra JSX en un .ts.
const JSX_ERROR_RE = /Expected ">" but found|The JSX syntax extension is not currently enabled|Unexpected "<"|Unterminated regular expression/;

/** ¿Este contenido tiene JSX? */
export const hasJsx = (content) => JSX_RE.test(String(content ?? '').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ''));

const isTsCode = (path) => /^src\/.*\.ts$/.test(path) && !path.endsWith('.d.ts');

/**
 * Archivos nuevos .ts con JSX → .tsx. Con `errorFile` (respaldo tras un error de
 * compilación), sólo ese archivo y sólo si el mensaje es de JSX.
 * @returns {{ files: Map<string,string>, renamed: [string,string][] }}
 */
export function renameJsxTsFiles(files, originalFiles, { errorFile = null, errorMessage = '' } = {}) {
  const renamed = [];
  const out = new Map(files);
  const candidates = errorFile ? [errorFile] : [...files.keys()];
  for (const path of candidates) {
    if (!isTsCode(path) || originalFiles.has(path)) continue;
    const content = files.get(path);
    if (typeof content !== 'string') continue;
    if (errorFile ? !(JSX_ERROR_RE.test(errorMessage) && /<[A-Za-z]/.test(content)) : !hasJsx(content)) continue;
    const target = `${path}x`;
    if (out.has(target)) continue;
    out.delete(path);
    out.set(target, content);
    renamed.push([path, target]);
  }
  return { files: renamed.length ? out : files, renamed };
}
