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
    const tag = /\bas\s+(\$[A-Za-z_]*\$)/i.exec(text.slice(m.index));
    if (!tag) continue;
    const open = m.index + tag.index;
    const bodyStart = open + tag[0].length;
    const bodyEnd = text.indexOf(tag[1], bodyStart);
    if (bodyEnd === -1) continue;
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

/** ¿La función es "de formulario"? Escribe y no depende de la identidad de quien llama. */
function isFormFunction(fn) {
  const writes = /\b(?:insert\s+into|update\s+[\w."]+\s+set|delete\s+from)\b/i.test(fn.body);
  return writes && !/\bauth\s*\.\s*uid\s*\(|\bhas_role\s*\(|\bauth\s*\.\s*jwt\s*\(/i.test(fn.body);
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
export function evaluatePublicFunctions(fns, { anonInsertTables = new Set(), grantsSql = '' } = {}) {
  const findings = [];
  for (const fn of fns ?? []) {
    if (!isFormFunction(fn)) continue;
    const at = { fn: fn.name, path: fn.path ?? '' };
    const body = fn.body;
    const isDefiner = /\bsecurity\s+definer\b/i.test(fn.header);
    if (!isDefiner) continue; // invoker: corre con los permisos del visitante, y las políticas mandan
    if (!/\bset\s+search_path\b/i.test(fn.header)) findings.push({ kind: 'fn-search-path', ...at, fixable: true });
    if (/\bexecute\b(?!\s+(?:function|procedure))/i.test(body)) findings.push({ kind: 'fn-dynamic-sql', ...at });
    const target = FORBIDDEN_TARGET.exec(body) ?? FORBIDDEN_DDL.exec(body);
    if (target) findings.push({ kind: 'fn-forbidden-write', ...at, detail: target[0].trim() });
    if (/\bupdate\s+(?:only\s+)?[\w."]+\s+set\b|\bdelete\s+from\b|\bdo\s+update\b/i.test(body)) findings.push({ kind: 'fn-not-insert-only', ...at });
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
