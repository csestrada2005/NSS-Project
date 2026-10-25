// ---------------------------------------------------------------------------
// Pista para «arregla x» (2026-10-25, bloque 4 de QUEUE). Un pedido de arreglo sobre un proyecto que
// compila antes moría en «compila bien, ¿qué error ves?». Casi nada de lo que se rompe es un error de
// compilación: son datos que no existen, permisos o lógica. Aquí, SIN IA, se busca el texto que cita la
// persona en el código del sitio, se mira qué tablas/funciones toca ese código y qué dice el SQL del
// proyecto sobre ellas. Sólo hechos: la IA decide qué hacer con ellos.
// ---------------------------------------------------------------------------

const CODE = /^src\/.*\.(?:tsx?|jsx?)$/;
const SQL = /\.sql$/;
const MAX_HITS = 5;
const MAX_LINE = 400;

/** minúsculas, sin acentos ni signos, espacios colapsados: «No pudimos…» ≈ «no pudimos». */
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Fragmentos de lo que escribió la persona que valga la pena buscar en el código (≥ 3 palabras; los largos en ventanas de 5). */
function fragments(texts) {
  const out = new Set();
  for (const text of texts) {
    for (const piece of text.split(/[.,;:!?¿¡"“”«»\n]+/)) {
      const n = norm(piece);
      const w = n.split(' ');
      if (n.length < 12 || w.length < 3) continue;
      // ventanas de 5 palabras: «dice no pudimos cargar…» sigue coincidiendo con el texto del código, sin el «dice»
      if (w.length <= 5) out.add(n);
      else for (let i = 0; i + 5 <= w.length; i += 1) out.add(w.slice(i, i + 5).join(' '));
    }
  }
  return [...out];
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const names = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

/**
 * @param {string} input pedido de la persona
 * @param {Map<string, string>} files proyecto completo
 * @param {Array<{ role: string, content: string }>} [chatHistory] se usan sus últimos mensajes de la persona
 * @returns {{ note: string, hits: { path: string, line: number }[], tables: string[] } | null} null = sin pista
 */
export function findFixLead(input, files, chatHistory = []) {
  const earlier = chatHistory.filter((m) => m.role === 'user').slice(-3).map((m) => m.content);
  const frags = fragments([input, ...earlier]);
  if (frags.length === 0) return null;

  const hits = [];
  for (const [path, text] of files) {
    if (!CODE.test(path) || hits.length >= MAX_HITS) continue;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length && hits.length < MAX_HITS; i += 1) {
      if (lines[i].length > MAX_LINE) continue;
      const n = norm(lines[i]);
      if (n && frags.some((f) => n.includes(f))) hits.push({ path, line: i + 1 });
    }
  }
  if (hits.length === 0) return null;

  const sql = [...files].filter(([p]) => SQL.test(p));
  const tables = new Set();
  const rpcs = new Set();
  for (const path of new Set(hits.map((h) => h.path))) {
    const text = files.get(path) ?? '';
    names(text, /\.from\(\s*['"`]([A-Za-z_]\w*)['"`]/g).forEach((t) => tables.add(t));
    names(text, /\.rpc\(\s*['"`]([A-Za-z_]\w*)['"`]/g).forEach((r) => rpcs.add(r));
  }

  const facts = [];
  for (const h of hits) facts.push(`- The text the user quotes is in ${h.path}:${h.line}.`);
  for (const t of tables) {
    const create = sql.find(([, s]) => new RegExp(`create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(?:public\\.)?"?${t}"?\\s*\\(`, 'i').test(s));
    const seeds = sql.filter(([, s]) => new RegExp(`insert\\s+into\\s+(?:public\\.)?"?${t}"?[\\s(]`, 'i').test(s));
    if (!create) { facts.push(`- That code reads table \`${t}\`; no migration in the project creates it.`); continue; }
    facts.push(`- That code reads table \`${t}\` (created in ${create[0]}). ${seeds.length === 0 ? 'No SQL file inserts any row into it: the table is created EMPTY.' : `Rows are inserted in ${seeds.map(([p]) => p).join(', ')}.`}`);
  }
  for (const r of rpcs) {
    const def = sql.find(([, s]) => new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+(?:public\\.)?"?${r}"?\\s*\\(`, 'i').test(s));
    facts.push(def ? `- That code calls function \`${r}\` (defined in ${def[0]}).` : `- That code calls function \`${r}\`; no migration defines it.`);
  }

  const note = [
    'DIAGNOSTIC LEAD (found by Wyrd before planning, from the text the user quoted; facts only, verify against the code before acting):',
    ...facts,
    'The project compiles, so look for a data, permission or logic cause, not a syntax error. Migrations already applied are never edited: any SQL fix goes in a NEW migration.',
  ].join('\n');
  return { note, hits, tables: [...tables] };
}
