/**
 * valueContract — el formulario manda valores que la base no acepta (2026-10-21/22, Pilates Brisa).
 *
 * Caso real: `crear_reserva` (escrita por la IA) sólo acepta `p_clase not in ('Pilates Reformer', 'Pilates Mat', …)`, pero el
 * formulario mandó `pilates-mat`: el `value` de cada <option> era el `id` del dato (`clases[0].id`) y no su `nombre`.
 * `P0001: La clase "pilates-mat" no es válida`. El contrato código↔base de columnas y parámetros no ve los VALORES.
 *
 * Esto sí se puede ver y arreglar SIN IA cuando los dos lados son texto literal:
 *  - la base: una lista cerrada, en DOS caminos de formulario:
 *      · función: `p_x not in ('a', 'b')` en su cuerpo, llamada con `.rpc('fn', { p_x: form.x })`;
 *      · insert directo (una tabla): `check (x in ('a', 'b'))` en la tabla, con `.from('t').insert({ x: form.x })`;
 *  - el código: un <select name="x"> cuyas opciones salen de un arreglo de `@/data/…`
 *    (`{arr.map((c) => <option value={c.id}>…)}`) y ese arreglo, con valores de texto por propiedad.
 * Si los valores de la propiedad usada (`id`) no están en la lista y los de OTRA propiedad (`nombre`) sí, se cambia el `value` de
 * las opciones y el valor inicial (`arr[0].id` → `arr[0].nombre`). Si el archivo usa el valor del campo para otra cosa
 * (`arr.find((c) => c.id === form.clase)`) no se toca nada: se reporta. Lo que no se puede leer no se adivina.
 *
 * shortcut: los valores que vienen de la base (opciones leídas de una tabla) no se ven; sólo `.rpc()` e insert/upsert con
 * objeto literal o `const payload = {…}`; los `check` de `create table` y `alter table … add column / add constraint`.
 */
import { objectParts, splitTop, lineOf, parenBody, stripSqlComments, norm } from './columnContract.js';
import { functionDefsOf } from './rlsPolicyGuard.js';

const strings = (list) => [...list.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
const LIST = String.raw`\(\s*((?:'(?:[^']|'')*'\s*,?\s*)+)\)`;

/** Listas cerradas de las funciones: Map función → Map parámetro → valores aceptados. */
export function closedListsOfFunctions(files) {
  const out = new Map();
  for (const [name, def] of functionDefsOf(files, [])) {
    for (const m of def.body.matchAll(new RegExp(String.raw`\b([A-Za-z_]\w*)\s+not\s+in\s*${LIST}`, 'gi'))) {
      const param = m[1].toLowerCase();
      if (!def.params.includes(param)) continue;
      if (!out.has(name)) out.set(name, new Map());
      out.get(name).set(param, strings(m[2]));
    }
  }
  return out;
}

/** Listas cerradas de las tablas: Map tabla → Map columna → valores aceptados (`check (x in ('a', 'b'))`). */
export function closedListsOfTables(files) {
  const out = new Map();
  const add = (table, column, values) => {
    if (!out.has(table)) out.set(table, new Map());
    out.get(table).set(column, values);
  };
  const checkRe = new RegExp(String.raw`\bcheck\s*\(\s*"?(\w+)"?\s+in\s*${LIST}\s*\)`, 'i');
  for (const [path, raw] of [...files].filter(([p, c]) => /^supabase\/migrations\/.+\.sql$/.test(p) && typeof c === 'string').sort(([a], [b]) => a.localeCompare(b))) {
    const sql = stripSqlComments(raw);
    for (const m of sql.matchAll(/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?("[^"]+"|[\w.]+)\s*\(/gi)) {
      const block = parenBody(sql, m.index + m[0].length - 1);
      if (!block) continue;
      for (const part of splitTop(block.body)) {
        const c = checkRe.exec(part);
        if (c) add(norm(m[1]), c[1].toLowerCase(), strings(c[2]));
      }
    }
    for (const m of sql.matchAll(/\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?("[^"]+"|[\w.]+)\s+([^;]*);/gi)) {
      const c = checkRe.exec(m[2]);
      if (c) add(norm(m[1]), c[1].toLowerCase(), strings(c[2]));
    }
  }
  return out;
}

/** Los valores de texto por propiedad de cada elemento de `export const arr = [ {…}, {…} ]`. */
function dataValues(files, content, arrayName) {
  const imp = new RegExp(`import\\s*\\{[^}]*\\b${arrayName}\\b[^}]*\\}\\s*from\\s*['"]@/data/([\\w./-]+)['"]`).exec(content);
  if (!imp) return null;
  const file = ['.ts', '.tsx', '.js', '.jsx'].map((ext) => `src/data/${imp[1]}${ext}`).find((p) => typeof files.get(p) === 'string');
  if (!file) return null;
  const src = files.get(file);
  const decl = new RegExp(`export\\s+const\\s+${arrayName}\\b[^=]*=\\s*\\[`).exec(src);
  if (!decl) return null;
  let depth = 0;
  let end = -1;
  for (let i = decl.index + decl[0].length - 1; i < src.length; i++) {
    if (src[i] === '[') depth++;
    else if (src[i] === ']' && --depth === 0) { end = i; break; }
  }
  if (end < 0) return null;
  const items = splitTop(src.slice(decl.index + decl[0].length, end)).filter((p) => p.startsWith('{'));
  const byKey = new Map();
  items.forEach((item, i) => {
    for (const part of objectParts(item, 0) ?? []) {
      const m = /^["']?(\w+)["']?\s*:\s*(['"])((?:\\.|(?!\2)[^\\])*)\2\s*$/.exec(part);
      if (!m) continue;
      if (!byKey.has(m[1])) byKey.set(m[1], []);
      byKey.get(m[1])[i] = m[3];
    }
  });
  return { count: items.length, byKey };
}

/** El objeto que recibe un insert/upsert (literal o `const payload = {…}` del mismo archivo): sus partes `clave: valor`. */
function insertParts(content, afterParen) {
  const rest = content.slice(afterParen);
  const lit = /^\s*\[?\s*\{/.exec(rest);
  if (lit) return objectParts(content, afterParen + lit[0].length - 1) ?? [];
  const ref = /^\s*([A-Za-z_$][\w$]*)\s*[,)]/.exec(rest);
  const decl = ref && new RegExp(`\\b(?:const|let|var)\\s+${ref[1].replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=\\s*\\{`).exec(content);
  return decl ? objectParts(content, decl.index + decl[0].length - 1) ?? [] : [];
}

/** `columna: form.campo` (o `form.campo.trim()`): la columna/parámetro y el campo del formulario. null si el valor no es eso. */
const fieldOf = (part) => {
  const m = /^["']?(\w+)["']?\s*:\s*[A-Za-z_$][\w$]*\.([A-Za-z_$][\w$]*)(?:\.trim\(\))?\s*$/.exec(part);
  return m ? { key: m[1], field: m[2] } : null;
};

/**
 * El <select name="campo"> del archivo y de dónde salen sus opciones, comparados con la lista cerrada de la base.
 * @returns el desajuste, o null si coinciden / no se puede leer
 */
function mismatchFor(files, path, content, field, closed, target) {
  const select = new RegExp(`<select\\b[^>]*\\b(?:name|id)=["']${field}["'][^>]*>([\\s\\S]*?)</select>`).exec(content);
  if (!select) return null;
  const opt = /\{\s*(\w+)\.map\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\(?\s*<option\b[^>]*?\bvalue=\{\s*\2\.(\w+)\s*\}/.exec(select[1]);
  if (!opt) return null;
  const [, arrayName, itemVar, valueKey] = opt;
  const data = dataValues(files, content, arrayName);
  if (!data || data.count === 0) return null;
  const all = (key) => (data.byKey.get(key) ?? []);
  const complete = (key) => all(key).filter((v) => v !== undefined).length === data.count;
  if (complete(valueKey) && all(valueKey).every((v) => closed.includes(v))) return null; // ya coinciden
  const fixKey = [...data.byKey.keys()].find((k) => k !== valueKey && complete(k) && all(k).every((v) => closed.includes(v))) ?? null;
  const usedElsewhere = new RegExp(`\\b${arrayName}\\.(?:find|findIndex|some|filter)\\(`).test(content);
  const valueAt = select.index + select[0].indexOf(opt[0]) + opt[0].lastIndexOf('value={');
  return {
    path, line: lineOf(content, valueAt), ...target, field, arrayName, itemVar, valueKey,
    fixKey: usedElsewhere ? null : fixKey, closed, valueAt,
    ...(usedElsewhere ? { reason: 'el archivo usa el valor del campo para otra cosa (find/filter)' } : fixKey ? {} : { reason: 'ninguna propiedad del dato coincide con la lista de la base' }),
  };
}

/**
 * @param {Map<string, string>} files todo el proyecto
 * @param {Iterable<string>} [onlyPaths] sólo se juzgan esos archivos de código
 * @returns {{ path: string, line: number, via: 'rpc' | 'insert', fn: string, param: string, field: string, arrayName: string, itemVar: string,
 *   valueKey: string, fixKey: string | null, closed: string[], valueAt: number, reason?: string }[]}
 *   `fn` es la función (rpc) o la tabla (insert); `param` es el parámetro o la columna.
 */
export function findValueMismatches(files, onlyPaths) {
  const fnLists = closedListsOfFunctions(files);
  const tableLists = closedListsOfTables(files);
  if (fnLists.size === 0 && tableLists.size === 0) return [];
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = [];
  for (const [path, content] of files) {
    if (!/^src\/.+\.[jt]sx$/.test(path) || typeof content !== 'string' || (only && !only.has(path))) continue;
    for (const call of content.matchAll(/\.rpc\(\s*['"`]([\w.]+)['"`]\s*,\s*\{/g)) {
      const byParam = fnLists.get(call[1].toLowerCase());
      if (!byParam) continue;
      for (const part of objectParts(content, call.index + call[0].length - 1) ?? []) {
        const arg = fieldOf(part);
        const closed = arg && byParam.get(arg.key.toLowerCase());
        if (!arg || !closed) continue;
        const m = mismatchFor(files, path, content, arg.field, closed, { via: 'rpc', fn: call[1], param: arg.key });
        if (m) out.push(m);
      }
    }
    for (const call of content.matchAll(/\.from\(\s*['"`](?:public\.)?(\w+)['"`]\s*\)\s*\.(?:insert|upsert)\(/g)) {
      const byColumn = tableLists.get(call[1].toLowerCase());
      if (!byColumn) continue;
      for (const part of insertParts(content, call.index + call[0].length)) {
        const arg = fieldOf(part);
        const closed = arg && byColumn.get(arg.key.toLowerCase());
        if (!arg || !closed) continue;
        const m = mismatchFor(files, path, content, arg.field, closed, { via: 'insert', fn: call[1], param: arg.key });
        if (m && !out.some((x) => x.path === m.path && x.valueAt === m.valueAt)) out.push(m);
      }
    }
  }
  return out;
}

/** Aplica los arreglos seguros. @returns {Map<string, string>} sólo los archivos que cambian */
export function applyValueFixes(files, mismatches) {
  const out = new Map();
  for (const m of mismatches) {
    if (!m.fixKey) continue;
    let src = out.get(m.path) ?? files.get(m.path);
    const at = src.indexOf(`value={${m.itemVar}.${m.valueKey}}`, m.valueAt - 1);
    if (at < 0) continue;
    src = src.slice(0, at) + `value={${m.itemVar}.${m.fixKey}}` + src.slice(at + `value={${m.itemVar}.${m.valueKey}}`.length);
    // El valor inicial del estado: `clase: clases[0].id` → `clase: clases[0].nombre`
    src = src.replace(new RegExp(`(\\b${m.field}\\s*:\\s*${m.arrayName}\\[0\\]\\.)${m.valueKey}\\b`), `$1${m.fixKey}`);
    out.set(m.path, src);
  }
  return out;
}

/** El mensaje de aviso cuando no se pudo arreglar solo. */
export function valueMismatchMessage(m) {
  const where = m.via === 'insert' ? `the column "${m.param}" of table "${m.fn}", whose check only accepts` : `"${m.param}" to the database function "${m.fn}", which only accepts`;
  return `${m.path}(${m.line},0): the form sends ${m.arrayName}[…].${m.valueKey} as ${where}: ${m.closed.join(', ')}. ` +
    'Make the value the form sends one of those, or remove the fixed list from the database.';
}
