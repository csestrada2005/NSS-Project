// ---------------------------------------------------------------------------
// Tablas de opciones que quedan VACÍAS (2026-10-25, bloque 3a, check de Pilates Brisa): la IA creó `clases` sin una sola fila, el
// formulario de reservas leyó cero filas y se quedó sin poder enviar. Sin IA ni red: tablas que una página PÚBLICA lee, que alguna
// migración crea y a las que ninguna migración (ni función) les inserta nada. Sirve para avisar en el chat; no inventa filas.
// ---------------------------------------------------------------------------

const CODE = /^src\/.*\.[jt]sx?$/;
const NOT_PUBLIC = /^src\/(?:pages|components)\/(?:admin|cliente)\/|^src\/modules\/|\.test\.|^src\/lib\//;
const SQL = /^supabase\/migrations\/.+\.sql$/;
const READ = /\.from\(\s*['"`](?:public\.)?([A-Za-z_]\w*)['"`]\s*\)\s*\.select\b/g;

/**
 * @param {Map<string, string>} files
 * @returns {string[]} nombres de tabla, ordenados
 */
export function emptyCatalogTables(files) {
  const sql = [...files].filter(([p, c]) => SQL.test(p) && typeof c === 'string').map(([, c]) => c).join('\n');
  const created = new Set([...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([A-Za-z_]\w*)"?/gi)].map((m) => m[1].toLowerCase()));
  const inserted = new Set([...sql.matchAll(/insert\s+into\s+(?:public\.)?"?([A-Za-z_]\w*)"?/gi)].map((m) => m[1].toLowerCase()));
  const read = new Set();
  for (const [path, text] of files) {
    if (!CODE.test(path) || NOT_PUBLIC.test(path) || typeof text !== 'string') continue;
    for (const m of text.matchAll(READ)) read.add(m[1].toLowerCase());
  }
  return [...read].filter((t) => created.has(t) && !inserted.has(t)).sort();
}
