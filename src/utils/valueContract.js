/**
 * valueContract — el formulario manda valores que la base no acepta (2026-10-21, Pilates Brisa).
 *
 * Caso real: `crear_reserva` (escrita por la IA) sólo acepta `p_clase not in ('Pilates Reformer', 'Pilates Mat', …)`, pero el
 * formulario mandó `pilates-mat`: el `value` de cada <option> era el `id` del dato (`clases[0].id`) y no su `nombre`.
 * `P0001: La clase "pilates-mat" no es válida`. El contrato código↔base de columnas y parámetros no ve los VALORES.
 *
 * Esto sí se puede ver y arreglar SIN IA cuando los dos lados son texto literal:
 *  - la base: una lista cerrada en la función (`p_x not in ('a', 'b')`);
 *  - el código: `.rpc('fn', { p_x: form.x })`, un <select name="x"> cuyas opciones salen de un arreglo de `@/data/…`
 *    (`{arr.map((c) => <option value={c.id}>…)}`) y ese arreglo, con valores de texto por propiedad.
 * Si los valores de la propiedad usada (`id`) no están en la lista y los de OTRA propiedad (`nombre`) sí, se cambia el `value` de
 * las opciones y el valor inicial (`arr[0].id` → `arr[0].nombre`). Si el archivo usa el valor del campo para otra cosa
 * (`arr.find((c) => c.id === form.clase)`) no se toca nada: se reporta. Lo que no se puede leer no se adivina.
 *
 * shortcut: sólo `.rpc()` con objeto literal y listas `not in (…)` de funciones; las listas de `check` de una tabla (inserts
 * directos) y los valores que vienen de la base no se ven.
 */
import { objectParts, splitTop, lineOf } from './columnContract.js';
import { functionDefsOf } from './rlsPolicyGuard.js';

const strings = (list) => [...list.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));

/** Listas cerradas de las funciones: Map función → Map parámetro → valores aceptados. */
export function closedListsOfFunctions(files) {
  const out = new Map();
  for (const [name, def] of functionDefsOf(files, [])) {
    for (const m of def.body.matchAll(/\b([A-Za-z_]\w*)\s+not\s+in\s*\(\s*((?:'(?:[^']|'')*'\s*,?\s*)+)\)/gi)) {
      const param = m[1].toLowerCase();
      if (!def.params.includes(param)) continue;
      if (!out.has(name)) out.set(name, new Map());
      out.get(name).set(param, strings(m[2]));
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
    const parts = objectParts(item, 0) ?? [];
    for (const part of parts) {
      const m = /^["']?(\w+)["']?\s*:\s*(['"])((?:\\.|(?!\2)[^\\])*)\2\s*$/.exec(part);
      if (!m) continue;
      if (!byKey.has(m[1])) byKey.set(m[1], []);
      byKey.get(m[1])[i] = m[3];
    }
  });
  return { count: items.length, byKey };
}

/**
 * @param {Map<string, string>} files todo el proyecto
 * @param {Iterable<string>} [onlyPaths] sólo se juzgan esos archivos de código
 * @returns {{ path: string, line: number, fn: string, param: string, field: string, arrayName: string, itemVar: string, valueKey: string,
 *   fixKey: string | null, closed: string[], valueAt: number, reason?: string }[]}
 */
export function findValueMismatches(files, onlyPaths) {
  const lists = closedListsOfFunctions(files);
  if (lists.size === 0) return [];
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = [];
  for (const [path, content] of files) {
    if (!/^src\/.+\.[jt]sx$/.test(path) || typeof content !== 'string' || (only && !only.has(path))) continue;
    for (const call of content.matchAll(/\.rpc\(\s*['"`]([\w.]+)['"`]\s*,\s*\{/g)) {
      const closedByParam = lists.get(call[1].toLowerCase());
      if (!closedByParam) continue;
      for (const part of objectParts(content, call.index + call[0].length - 1) ?? []) {
        const arg = /^(\w+)\s*:\s*[A-Za-z_$][\w$]*(?:\.([A-Za-z_$][\w$]*))\s*$/.exec(part);
        const closed = arg && closedByParam.get(arg[1].toLowerCase());
        if (!arg || !closed) continue;
        const field = arg[2];
        const select = new RegExp(`<select\\b[^>]*\\b(?:name|id)=["']${field}["'][^>]*>([\\s\\S]*?)</select>`).exec(content);
        if (!select) continue;
        const opt = /\{\s*(\w+)\.map\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\(?\s*<option\b[^>]*?\bvalue=\{\s*\2\.(\w+)\s*\}/.exec(select[1]);
        if (!opt) continue;
        const [, arrayName, itemVar, valueKey] = opt;
        const data = dataValues(files, content, arrayName);
        if (!data || data.count === 0) continue;
        const all = (key) => (data.byKey.get(key) ?? []);
        const complete = (key) => all(key).filter((v) => v !== undefined).length === data.count;
        if (complete(valueKey) && all(valueKey).every((v) => closed.includes(v))) continue; // ya coinciden
        const fixKey = [...data.byKey.keys()].find((k) => k !== valueKey && complete(k) && all(k).every((v) => closed.includes(v))) ?? null;
        const usedElsewhere = new RegExp(`\\b${arrayName}\\.(?:find|findIndex|some|filter)\\(`).test(content);
        const valueAt = select.index + select[0].indexOf(opt[0]) + opt[0].lastIndexOf(`value={`);
        out.push({
          path, line: lineOf(content, valueAt), fn: call[1], param: arg[1], field, arrayName, itemVar, valueKey,
          fixKey: usedElsewhere ? null : fixKey, closed, valueAt,
          ...(usedElsewhere ? { reason: 'el archivo usa el valor del campo para otra cosa (find/filter)' } : fixKey ? {} : { reason: 'ninguna propiedad del dato coincide con la lista de la base' }),
        });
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
  return `${m.path}(${m.line},0): the form sends ${m.arrayName}[…].${m.valueKey} as "${m.param}" to the database function "${m.fn}", ` +
    `but that function only accepts: ${m.closed.join(', ')}. Make the value the form sends one of those, or remove the fixed list from the function.`;
}
