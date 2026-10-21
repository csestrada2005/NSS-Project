/**
 * publicFormGuard — ¿un formulario PÚBLICO escribe en la base como debe? (2026-10-21)
 *
 * Caso real (Pilates Brisa): `ReservaForm.tsx` armaba `const payload = {…}` y
 * hacía `.insert(payload)` en `reservas`: columna que no existe, `cliente_id`
 * obligatorio que el visitante no puede conocer, `estado` mandado desde el
 * navegador, y ids de `@/data/clases` como respaldo falso. El revisor de
 * contrato sólo leía `.insert({…})` literal y no vio nada.
 *
 * Sin modelo, sin red. Sólo páginas públicas (no `admin/`, no `cliente/`, no
 * `modules/`). Veredictos:
 *  - 'must-be-function': el insert directo no alcanza (varias tablas, clave
 *    obligatoria hacia una tabla cerrada a anon, o valores que fija el servidor).
 *  - 'public-mutation': update/delete desde una página pública, siempre.
 *  - 'fake-fallback': ids de `@/data/…` donde va un id de la base.
 *  - 'unverifiable' (aviso, no bloquea): el objeto se arma en otro lado.
 *
 * shortcut: sólo `create table` (no `alter … add column not null references` ni
 * `foreign key (…)` de tabla) y `.from('literal')`; lo demás no se ve, subir si aparece.
 */
import { norm, parenBody, splitTop, stripSqlComments, lineOf, writesInCode } from './columnContract.js';

const MIGRATION = /^supabase\/migrations\/.+\.sql$/;
const PUBLIC_CODE = /^src\/.+\.(tsx?|jsx?)$/;
const NOT_PUBLIC = /\/(admin|cliente)\/|^src\/modules\//;
const NOT_COLUMNS = /^(constraint|primary|unique|check|foreign|exclude|like)$/i;
const SERVER_VALUES = new Set(['estado', 'status', 'approved', 'aprobado', 'role', 'rol', 'total', 'monto', 'amount', 'precio', 'price', 'created_at']);

const migrationsOf = (files) =>
  files.filter(([p, c]) => MIGRATION.test(p) && typeof c === 'string').sort(([a], [b]) => a.localeCompare(b));

/** Columnas obligatorias (not null, sin default) por tabla, con la tabla a la que apuntan si la hay. */
function requiredColumns(files) {
  const tables = new Map();
  for (const [, raw] of migrationsOf(files)) {
    const sql = stripSqlComments(raw);
    const createRe = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?("[^"]+"|[\w.]+)\s*\(/gi;
    let m;
    while ((m = createRe.exec(sql))) {
      const block = parenBody(sql, m.index + m[0].length - 1);
      if (!block) continue;
      const required = [];
      for (const part of splitTop(block.body)) {
        const col = part.split(/\s+/)[0];
        if (!col || NOT_COLUMNS.test(col)) continue;
        if (!/\bnot\s+null\b/i.test(part) || /\b(default|generated|primary\s+key)\b/i.test(part)) continue;
        const ref = /\breferences\s+("[^"]+"|[\w.]+)/i.exec(part);
        required.push({ column: norm(col), ref: ref ? norm(ref[1]) : null });
      }
      tables.set(norm(m[1]), required);
    }
  }
  return tables;
}

/** Tablas con una política de INSERT abierta a anon (sin has_role ni auth.uid() en la condición). */
function anonWritableTables(files) {
  const open = new Set();
  for (const [, raw] of migrationsOf(files)) {
    for (const stmt of stripSqlComments(raw).split(';')) {
      const p = /\bcreate\s+policy\s+(?:"[^"]*"|\w+)\s+on\s+("[^"]+"|[\w.]+)\s+(?:as\s+\w+\s+)?for\s+(insert|all)\b([\s\S]*)/i.exec(stmt);
      if (!p || /\bhas_role\s*\(|\bauth\.uid\s*\(/i.test(p[3])) continue;
      const roles = /\bto\s+([\w\s,"]+?)\s*(?:using|with\b|$)/i.exec(p[3])?.[1];
      if (!roles || /\b(anon|public)\b/i.test(roles)) open.add(norm(p[1]));
    }
  }
  return open;
}

/** Ids de `@/data/…` donde va un id de la base: `clases.map((c) => ({ id: c.id, … }))` en un archivo que también lee de la base. */
function fakeFallbacks(path, content) {
  if (!/\.from\(\s*['"`]/.test(content)) return [];
  const out = [];
  for (const imp of content.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]@\/data\/[^'"]+['"]/g)) {
    for (const item of imp[1].split(',')) {
      const name = item.trim().split(/\s+as\s+/).pop();
      if (!/^[A-Za-z_$][\w$]*$/.test(name)) continue;
      const re = new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\.map\\(\\s*\\(?\\s*(\\w+)[^)]*\\)?\\s*=>\\s*\\(?\\s*\\{[^}]*\\bid\\s*:\\s*\\1\\.id\\b`);
      const hit = re.exec(content);
      if (hit) out.push({ kind: 'fake-fallback', path, line: lineOf(content, hit.index), table: '', detail: name });
    }
  }
  return out;
}

/**
 * @param {Iterable<[string, string]>} files  path → contenido de todo el proyecto
 * @param {{ onlyPaths?: Iterable<string> }} [opts]  sólo se juzgan esos archivos
 * @returns {{ kind: 'must-be-function' | 'public-mutation' | 'fake-fallback' | 'unverifiable', path: string, line: number, table: string, detail: string }[]}
 */
export function findPublicFormIssues(files, opts = {}) {
  const all = [...files];
  const only = opts.onlyPaths ? new Set(opts.onlyPaths) : null;
  const required = requiredColumns(all);
  const anonOpen = anonWritableTables(all);
  const out = [];
  for (const [path, content] of all) {
    if (!PUBLIC_CODE.test(path) || NOT_PUBLIC.test(path) || typeof content !== 'string') continue;
    if (only && !only.has(path)) continue;
    out.push(...fakeFallbacks(path, content));
    const writes = writesInCode(content);
    const inserted = new Set(writes.filter((w) => w.op === 'insert' || w.op === 'upsert').map((w) => w.table));
    for (const w of writes) {
      const at = { path, line: w.line, table: w.table };
      if (w.op === 'update' || w.op === 'delete') {
        out.push({ kind: 'public-mutation', ...at, detail: w.op });
        continue;
      }
      if (!w.keys || w.spread) {
        out.push({ kind: 'unverifiable', ...at, detail: w.op });
        continue;
      }
      const why = [];
      if (inserted.size > 1) why.push(`escribe en varias tablas (${[...inserted].join(', ')})`);
      const blocked = (required.get(w.table) ?? []).filter((r) => r.ref && !anonOpen.has(r.ref));
      if (blocked.length) why.push(`${blocked.map((r) => `${r.column} → ${r.ref}`).join(', ')} es obligatoria y apunta a una tabla cerrada a visitantes`);
      const server = w.keys.filter((k) => SERVER_VALUES.has(k.toLowerCase()));
      if (server.length) why.push(`manda ${server.join(', ')}, que debe fijar el servidor`);
      if (why.length) out.push({ kind: 'must-be-function', ...at, detail: why.join('; ') });
    }
  }
  return out;
}

/** Mensaje para el reparador (sólo 'fake-fallback' se repara con IA; las demás esperan la función de la entrega 2). */
export function fakeFallbackMessage(i) {
  return `${i.path}(${i.line},0): error CONTRACT: the form builds its options from the static list "${i.detail}" ` +
    '(from @/data) when the database read fails or is empty, so the ids it sends are not real database ids. ' +
    'Remove that fallback: when the read fails show an error message in the site\'s language and do not let the form be ' +
    'submitted; never use ids from @/data where a database id goes.';
}
