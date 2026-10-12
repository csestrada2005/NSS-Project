// ---------------------------------------------------------------------------
// apostropheFix — reparación SIN IA del apóstrofo sin escapar (2026-10-12).
//
// Caso de producción (Vertigo, 2026-10-09): `title: 'Earth's last frontier'`
// en src/data/expeditions.ts → esbuild: Expected "}" but found "s". La
// reparación con Haiku reescribió el archivo entero (1699 tokens). El arreglo
// correcto es UNA barra: `'Earth\'s last frontier'`; nada más del archivo cambia.
//
// Sólo se toca un apóstrofo ENTRE DOS LETRAS, dentro de un texto entre comillas
// simples que abre justo después de `:`, `=`, `(`, `,`, `[`, `{`, `?` o
// `return`, en una línea cuyas comillas no cuadran. El texto visible de JSX
// (`<p>Don't worry</p>`) es válido y no encaja: ahí una barra se vería en
// pantalla. Si el caso no encaja con seguridad, no se toca nada y sigue el modelo.
// ---------------------------------------------------------------------------

const SYNTAX_ERROR = /^Expected .+ but found /;
const CODE_FILE = /\.(?:[jt]sx?|mjs|cjs)$/;
const OPENER = /(?:[:=(,[{?]|\breturn)\s*'/g;
const LETTER = /\p{L}/u;

/** Comillas simples sin escapar de la línea. */
function quoteCount(line) {
  let n = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === "'") n++;
  }
  return n;
}

/**
 * La línea con los apóstrofos entre letras escapados, o null si no hay un
 * arreglo seguro (comillas que ya cuadran, o que siguen sin cuadrar después).
 * @param {string} line
 * @returns {string|null}
 */
export function escapeApostrophesInLine(line) {
  if (quoteCount(line) % 2 === 0) return null;
  const inserts = [];
  OPENER.lastIndex = 0;
  let m;
  while ((m = OPENER.exec(line)) !== null) {
    let j = m.index + m[0].length;
    let closed = false;
    for (; j < line.length; j++) {
      if (line[j] === '\\') { j++; continue; }
      if (line[j] !== "'") continue;
      if (LETTER.test(line[j - 1] ?? '') && LETTER.test(line[j + 1] ?? '')) {
        inserts.push(j);
        continue;
      }
      closed = true;
      break;
    }
    if (!closed) return null;
    OPENER.lastIndex = j + 1;
  }
  if (inserts.length === 0) return null;
  let out = line;
  for (const at of inserts.reverse()) out = `${out.slice(0, at)}\\${out.slice(at)}`;
  return quoteCount(out) % 2 === 0 ? out : null;
}

/**
 * Intenta reparar TODO el lote sin modelo. Sólo devuelve archivos si cada
 * error del lote es un error de sintaxis en una línea con arreglo seguro. Se
 * arreglan también las demás líneas del mismo archivo con el mismo problema:
 * esbuild sólo reporta el primero, y cada vuelta del Verifier es un intento.
 * @param {{ errors: { message?: string|null, file?: string|null, line?: number|null }[] }} batch
 * @param {Map<string, string>} files
 * @param {Iterable<string>} protectedPaths  Restaurados: no se tocan.
 * @returns {{ files: Map<string, string>, fixes: string[] } | null}
 */
export function planApostropheFix(batch, files, protectedPaths = []) {
  const locked = new Set(protectedPaths);
  if (!batch?.errors?.length) return null;
  const paths = new Set();
  for (const err of batch.errors) {
    const path = err.file?.replace(/^virtual:/, '');
    if (!SYNTAX_ERROR.test(err.message ?? '') || !path || !CODE_FILE.test(path) || !err.line) return null;
    const source = files.get(path);
    if (source == null || locked.has(path)) return null;
    // La línea que señala el compilador tiene que tener arreglo seguro.
    if (escapeApostrophesInLine(source.split('\n')[err.line - 1] ?? '') === null) return null;
    paths.add(path);
  }
  const next = new Map(files);
  const fixes = [];
  for (const path of paths) {
    const lines = files.get(path).split('\n');
    lines.forEach((line, i) => {
      const fixed = escapeApostrophesInLine(line);
      if (fixed !== null) {
        lines[i] = fixed;
        fixes.push(`${path}:${i + 1} apóstrofo`);
      }
    });
    next.set(path, lines.join('\n'));
  }
  return { files: next, fixes };
}
