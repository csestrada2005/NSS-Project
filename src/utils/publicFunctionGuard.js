/**
 * publicFunctionGuard — funciones de la base que un visitante (anon) puede ejecutar (2026-10-21)
 *
 * Un formulario público con varias tablas, o con valores que fija el servidor, guarda por una función
 * `security definer` (receta `nebu-public-form-safe`). Esa función corre con los permisos del dueño, así que
 * si está mal hecha el visitante hace lo que la función deje hacer. Reglas fijas, sin IA, sobre el texto SQL
 * (de las migraciones al proponerlas, o de `pg_get_functiondef` en la base real):
 *
 *  - `security definer` con `set search_path` fijo (si no, el visitante puede suplantar tablas): ARREGLABLE.
 *  - sin SQL dinámico (`execute` con texto armado).
 *  - nunca escribe en `user_roles`, esquema `auth`, permisos (`grant`/`revoke`), DDL ni configuración del sitio.
 *  - sólo insert: `update`, `delete` y `on conflict … do update` son graves (`do nothing` sí).
 *  - devuelve sólo confirmación (uuid, boolean, text, número, void), nunca filas.
 *  - valida dentro (comprobación aproximada: un `raise`, `length(`, regex, `is null`, `case`).
 *  - las tablas destino están cerradas a anon (sin política de INSERT para anon/public).
 *  - ningún `grant` de tabla o de "todas las funciones" a anon/public.
 *
 * Una función es "de formulario" si ESCRIBE y no depende de quién llama (`auth.uid()`, `has_role(`): las que
 * dependen de la identidad (cancelar_pedido del panel de cliente) y las de sólo lectura (has_role) no se juzgan.
 * Excepción (2026-10-22, reserva con cuenta): si SÓLO inserta, `auth.uid()` no la saca del juicio — la función de
 * reservas usa la ficha de la sesión — y leer `auth.uid()` no cuenta como escribir en el esquema auth.
 *
 * shortcut: la comprobación de validación es aproximada y las funciones `language sql` con `$$` anidados no
 * se leen; subir a un parser SQL si aparecen falsos negativos.
 */
import { norm, stripSqlComments } from './columnContract.js';

const FORBIDDEN_TARGET = /\b(?:user_roles|auth\s*\.\s*\w+|site_settings|site_config|configuracion|ajustes)\b/i;
const FORBIDDEN_DDL = /\b(?:grant|revoke|alter|drop|create|truncate)\s+(?:all|execute|usage|select|insert|update|delete|table|role|user|policy|function|schema|extension|type|index)\b/i;
const SAFE_RETURNS = new Set(['void', 'uuid', 'boolean', 'bool', 'text', 'integer', 'int', 'int4', 'bigint', 'int8', 'smallint', 'numeric']);

/** Las funciones `create [or replace] function` de un texto SQL (o de pg_get_functiondef). */
export function functionsInSql(sql, path = '') {
  const text = stripSqlComments(String(sql ?? ''));
  const out = [];
  const re = /\bcreate\s+(?:or\s+replace\s+)?function\s+("[^"]+"|[\w.]+)\s*\(/gi;
  let m;
  while ((m = re.exec(text))) {
    const rest = text.slice(m.index);
    const tag = /\bas\s+(\$[A-Za-z_]*\$)/i.exec(rest);
    // El "as $$" de ESTA función viene antes del primer ";" (el de otra función, no).
    const semi = rest.indexOf(';');
    const bodyEnd = tag && (semi === -1 || tag.index < semi) ? text.indexOf(tag[1], m.index + tag.index + tag[0].length) : -1;
    if (!tag || bodyEnd === -1) {
      // Cuerpo que no sabemos leer (`as '…'`, `begin atomic … end`): nunca se ignora en silencio.
      const end = text.indexOf(';', m.index);
      const statement = text.slice(m.index, end === -1 ? text.length : end + 1);
      out.push({ path, name: norm(m[1]), statement, header: statement, body: '', tag: '', unreadable: true });
      continue;
    }
    const open = m.index + tag.index;
    const bodyStart = open + tag[0].length;
    const stmtEnd = text.indexOf(';', bodyEnd + tag[1].length);
    out.push({
      path,
      name: norm(m[1]),
      statement: text.slice(m.index, stmtEnd === -1 ? text.length : stmtEnd + 1),
      header: text.slice(m.index, open),
      body: text.slice(bodyStart, bodyEnd),
      tag: tag[1],
    });
    re.lastIndex = bodyEnd + tag[1].length;
  }
  return out;
}

/** Tablas con una política de INSERT para anon/public en el texto SQL. */
export function anonInsertTablesInSql(sql) {
  const open = new Set();
  for (const stmt of stripSqlComments(String(sql ?? '')).split(';')) {
    const p = /\bcreate\s+policy\s+(?:"[^"]*"|\w+)\s+on\s+("[^"]+"|[\w.]+)\s+(?:as\s+\w+\s+)?for\s+(insert|all)\b([\s\S]*)/i.exec(stmt);
    if (!p) continue;
    const roles = /\bto\s+([\w\s,"]+?)\s*(?:using|with\b|$)/i.exec(p[3])?.[1];
    if (!roles || /\b(anon|public)\b/i.test(roles)) open.add(norm(p[1]));
  }
  return open;
}

/** Cuerpo sin diferencias de formato (pg_get_functiondef conserva el cuerpo tal cual, no el encabezado). */
export const normalizeBody = (body) => String(body ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Huellas de las funciones de los módulos de Wyrd, del SQL que Wyrd instala (no del nombre de archivo ni del
 * nombre de la función: la IA puede escribir un archivo _wyrd_ o redefinir has_role con otro cuerpo).
 * @param {Iterable<string>} sqlTexts
 * @returns {Map<string, Set<string>>} nombre → cuerpos oficiales normalizados
 */
export function moduleFunctionFingerprints(sqlTexts) {
  const out = new Map();
  for (const sql of sqlTexts ?? []) {
    for (const fn of functionsInSql(sql)) {
      if (fn.unreadable) continue;
      if (!out.has(fn.name)) out.set(fn.name, new Set());
      out.get(fn.name).add(normalizeBody(fn.body));
    }
  }
  return out;
}

/**
 * Tablas «ficha» (una fila por persona: `user_id = auth.uid()`) que la función BUSCA y por las que FALLA si no hay fila, sin
 * crearla (2026-10-27, Pilates 4fa54e70: «no se encontró un cliente con esta sesión» con una clienta que acababa de registrarse
 * y aún no tenía ficha). La receta dice lo contrario: con sesión se usa la ficha de `auth.uid()` y se CREA si falta. Si el
 * cuerpo inserta en esa tabla no hay hallazgo. Comprobación aproximada sobre el texto.
 * @param {{ body: string, unreadable?: boolean }} fn
 * @returns {string[]} tablas
 */
export function fichaGaps(fn) {
  if (fn.unreadable || typeof fn.body !== 'string') return [];
  const body = fn.body;
  const tables = new Set();
  const lookup = /\bselect\b[^;]*?\binto\s+(\w+)\s+from\s+(?:"?public"?\s*\.\s*)?"?(\w+)"?(?:\s+\w+)?\s+where\s+[^;]*?\buser_id\s*=\s*auth\s*\.\s*uid\s*\(\s*\)/gi;
  for (const m of body.matchAll(lookup)) {
    const after = body.slice(m.index + m[0].length);
    if (new RegExp(`\\bif\\s+(?:${m[1]}\\s+is\\s+null|not\\s+found)\\s+then\\s+raise\\s+exception\\b`, 'i').test(after)) tables.add(norm(m[2]));
  }
  const exists = /\bif\s+not\s+exists\s*\(\s*select\b[^;]*?\bfrom\s+(?:"?public"?\s*\.\s*)?"?(\w+)"?[^;]*?\buser_id\s*=\s*auth\s*\.\s*uid\s*\(\s*\)[^;]*?\)\s*then\s+raise\s+exception\b/gi;
  for (const m of body.matchAll(exists)) tables.add(norm(m[1]));
  return [...tables].filter((t) => !new RegExp(`\\binsert\\s+into\\s+(?:"?public"?\\s*\\.\\s*)?"?${t}"?\\b`, 'i').test(body));
}

/** ¿La función es "de formulario"? Escribe y no depende de la identidad de quien llama. */
const MUTATES = /\bupdate\s+(?:only\s+)?[\w."]+\s+set\b|\bdelete\s+from\b|\bdo\s+update\b/i;
const readsUid = (body) => body.replace(/\bauth\s*\.\s*uid\s*\(\s*\)/gi, ' ');
function isFormFunction(fn) {
  const writes = /\b(?:insert\s+into|update\s+[\w."]+\s+set|delete\s+from)\b/i.test(fn.body);
  const identity = /\bhas_role\s*\(|\bauth\s*\.\s*jwt\s*\(/i.test(fn.body) ||
    (/\bauth\s*\.\s*uid\s*\(/i.test(fn.body) && MUTATES.test(fn.body));
  return writes && !identity;
}

function returnsOf(fn) {
  const afterParams = fn.header.replace(/^[\s\S]*?\)\s*(?=returns\b)/i, '');
  const m = /^returns\s+(setof\s+\S+|table\s*\(|[\w."]+(?:\[\])?)/i.exec(afterParams);
  return m ? m[1].toLowerCase().replace(/^public\./, '') : '';
}

/**
 * @param {{ path?: string, name: string, statement: string, header: string, body: string }[]} fns
 * @param {{ anonInsertTables?: Set<string>, grantsSql?: string }} [opts]
 *   anonInsertTables: tablas con política de INSERT para anon (del lote o de la base real).
 *   grantsSql: texto SQL a revisar por `grant` a anon (sólo en migraciones).
 * @returns {{ kind: string, fn: string, path: string, fixable?: boolean, detail?: string }[]}
 */
export function evaluatePublicFunctions(fns, { anonInsertTables = new Set(), grantsSql = '', moduleFns = new Map() } = {}) {
  const findings = [];
  for (const fn of fns ?? []) {
    const at = { fn: fn.name, path: fn.path ?? '' };
    // Función de un módulo de Wyrd: sólo pasa si su cuerpo es EXACTAMENTE el del SQL del módulo.
    const official = moduleFns.get(fn.name);
    if (official) {
      if (!fn.unreadable && official.has(normalizeBody(fn.body))) continue;
      findings.push({ kind: 'fn-module-modified', ...at, removable: true });
      continue;
    }
    // Cuerpo ilegible: no se adivina si escribe. Si es security definer (invoker corre con los permisos del visitante) → grave.
    if (fn.unreadable) {
      if (/\bsecurity\s+definer\b/i.test(fn.statement)) findings.push({ kind: 'fn-unreadable', ...at });
      continue;
    }
    // 2026-10-27: una función de CLIENTE CON SESIÓN que exige una ficha y no la crea (la clienta recién registrada no tiene).
    for (const table of fichaGaps(fn)) findings.push({ kind: 'fn-no-ficha', ...at, detail: table, soft: true });
    if (!isFormFunction(fn)) continue;
    const body = fn.body;
    const isDefiner = /\bsecurity\s+definer\b/i.test(fn.header);
    if (!isDefiner) continue; // invoker: corre con los permisos del visitante, y las políticas mandan
    if (!/\bset\s+search_path\b/i.test(fn.header)) findings.push({ kind: 'fn-search-path', ...at, fixable: true });
    if (/\bexecute\b(?!\s+(?:function|procedure))/i.test(body)) findings.push({ kind: 'fn-dynamic-sql', ...at });
    const target = FORBIDDEN_TARGET.exec(readsUid(body)) ?? FORBIDDEN_DDL.exec(body);
    if (target) findings.push({ kind: 'fn-forbidden-write', ...at, detail: target[0].trim() });
    if (MUTATES.test(body)) findings.push({ kind: 'fn-not-insert-only', ...at });
    const returns = returnsOf(fn);
    if (!SAFE_RETURNS.has(returns) || /\breturn\s+query\b/i.test(body)) findings.push({ kind: 'fn-returns-rows', ...at, detail: returns });
    if (!/\braise\s+(?:exception|'|")|\bchar_length\s*\(|\blength\s*\(|\s~\*?\s|\bis\s+(?:not\s+)?null\b|\bcase\b/i.test(body)) {
      findings.push({ kind: 'fn-no-validation', ...at });
    }
    for (const t of body.matchAll(/\binsert\s+into\s+("[^"]+"|[\w.]+)/gi)) {
      if (anonInsertTables.has(norm(t[1]))) findings.push({ kind: 'fn-destination-open', ...at, detail: norm(t[1]) });
    }
  }
  const grants = stripSqlComments(String(grantsSql ?? ''));
  for (const g of grants.matchAll(/\bgrant\s+([\s\S]*?)\s+to\s+([\w\s,"]+?)\s*(?:;|$)/gi)) {
    if (!/\b(?:anon|public)\b/i.test(g[2])) continue;
    // Sí: una función concreta, uso del esquema. No: tablas, "todas las funciones", secuencias.
    if (/\bon\s+function\b|\bon\s+schema\b|^usage\b/i.test(g[1]) && !/\ball\s+functions\b/i.test(g[1])) continue;
    findings.push({ kind: 'fn-grant-to-anon', fn: '', path: '', detail: g[0].trim().slice(0, 80) });
  }
  return findings;
}

/**
 * La migración sin esas funciones y sin sus grant/revoke (respaldo A: lo grave nunca llega a la base).
 * Las ilegibles se cortan hasta su "end;" (begin atomic) o su primer ";".
 */
export function removeFunctionsFromSql(sql, fnNames) {
  let out = String(sql ?? '');
  const names = [...fnNames].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (names.length === 0) return out;
  const alt = names.join('|');
  const create = new RegExp(`\\bcreate\\s+(?:or\\s+replace\\s+)?function\\s+(?:"?public"?\\s*\\.\\s*)?"?(?:${alt})"?\\s*\\(`, 'i');
  for (let guard = 0; guard < 50; guard++) {
    const m = create.exec(out);
    if (!m) break;
    const rest = out.slice(m.index);
    const tag = /\bas\s+(\$[A-Za-z_]*\$)/i.exec(rest);
    const semi = rest.indexOf(';');
    let end;
    if (tag && (semi === -1 || tag.index < semi)) {
      const close = rest.indexOf(tag[1], tag.index + tag[0].length);
      end = close === -1 ? rest.length : (rest.indexOf(';', close) + 1 || rest.length);
    } else if (/\bbegin\s+atomic\b/i.test(rest.slice(0, semi === -1 ? rest.length : semi + 200))) {
      const e = /\bend\s*;/i.exec(rest);
      end = e ? e.index + e[0].length : rest.length;
    } else {
      end = semi === -1 ? rest.length : semi + 1;
    }
    out = out.slice(0, m.index) + out.slice(m.index + end);
  }
  const on = new RegExp(`\\b(?:grant|revoke)\\b[^;]*?\\bon\\s+function\\s+(?:"?public"?\\s*\\.\\s*)?"?(?:${alt})"?\\s*\\([^;]*;`, 'gi');
  return out.replace(on, '').replace(/\n{3,}/g, '\n\n');
}

/** `set search_path = public` antes del `as $$` de las funciones indicadas que no lo tienen. Idempotente. */
export function fixFunctionSearchPath(sql, fnNames) {
  let out = sql;
  const re = /\bcreate\s+(?:or\s+replace\s+)?function\s+("[^"]+"|[\w.]+)\s*\(/gi;
  let m;
  while ((m = re.exec(out))) {
    if (!fnNames.has(norm(m[1]))) continue;
    const as = /\bas\s+\$[A-Za-z_]*\$/i.exec(out.slice(m.index));
    if (!as) continue;
    if (/\bset\s+search_path\b/i.test(out.slice(m.index, m.index + as.index))) continue;
    const at = m.index + as.index;
    out = `${out.slice(0, at)}set search_path = public\n  ${out.slice(at)}`;
    re.lastIndex = at;
  }
  return out;
}

/** Los grant a anon/public que el guard marca (tablas, "todas las funciones"), fuera de la migración. */
export function removeAnonGrants(sql) {
  return String(sql ?? '').replace(/\bgrant\s+([\s\S]*?)\s+to\s+([\w\s,"]+?)\s*;/gi, (whole, what, roles) => {
    if (!/\b(?:anon|public)\b/i.test(roles)) return whole;
    const fine = /\bon\s+function\b|\bon\s+schema\b|^usage\b/i.test(what) && !/\ball\s+functions\b/i.test(what);
    return fine ? whole : '';
  });
}

/**
 * Lo grave NUNCA llega a la base: el recorrido completo sobre UNA migración propuesta.
 *  1) sin IA: ruta de búsqueda fija; función de módulo redefinida, fuera.
 *  2) lo que sigue grave: UNA reparación (repair) — hasta aquí nada se propone ni se aplica.
 *  3) segunda revisión, una sola: limpio → 'repaired'; sigue grave → respaldo A: se quitan las funciones y
 *     el grant a anon, y 'fallback' (el que llama avisa en el chat).
 * Lo «blando» (`soft`, p. ej. fn-no-ficha) va a la misma reparación, pero si no se arregla NO se quita la función: borrar la
 * función de reservas rompería el sitio por algo que no es de seguridad. Se devuelve en `soft` para avisarlo en el chat.
 * @param {string} sql
 * @param {{ evaluate: (sql: string) => ReturnType<typeof evaluatePublicFunctions>, repair: (sql: string, findings: object[]) => Promise<string | null> }} deps
 * @returns {Promise<{ sql: string, outcome: 'clean' | 'fixed' | 'repaired' | 'fallback', removed: string[], fixed: string[], soft: string[] }>}
 */
export async function guardFunctionsInMigration(sql, { evaluate, repair }) {
  let current = sql;
  const first = evaluate(current);
  const searchPath = new Set(first.filter((f) => f.fixable).map((f) => f.fn));
  if (searchPath.size > 0) current = fixFunctionSearchPath(current, searchPath);
  const redefined = first.filter((f) => f.removable).map((f) => f.fn);
  if (redefined.length > 0) current = removeFunctionsFromSql(current, redefined);
  const fixed = [...searchPath, ...redefined];
  let left = evaluate(current);
  if (left.length === 0) return { sql: current, outcome: current === sql ? 'clean' : 'fixed', removed: redefined, fixed, soft: [] };
  const repaired = await repair(current, left);
  if (repaired !== null && repaired !== undefined) current = repaired;
  left = evaluate(current);
  const hard = left.filter((f) => !f.soft);
  const soft = [...new Set(left.filter((f) => f.soft).map((f) => f.fn))];
  if (hard.length === 0) return { sql: current, outcome: 'repaired', removed: redefined, fixed, soft };
  const names = [...new Set(hard.map((f) => f.fn).filter(Boolean))];
  let cleaned = removeFunctionsFromSql(current, names);
  if (hard.some((f) => f.kind === 'fn-grant-to-anon')) cleaned = removeAnonGrants(cleaned);
  return { sql: cleaned, outcome: 'fallback', removed: [...redefined, ...names], fixed, soft };
}
