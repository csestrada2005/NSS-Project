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
 *  - 'send-fixed-field': manda un estatus que la base fija (enum/check con default constante): se quita del
 *    formulario y la política lo fija (statusPin.js). Lo decide la columna, no el nombre: `estado: 'Puebla'`
 *    (sin check de estatus) es un dato legítimo.
 *  - 'insert-read-back': `.insert(…).select()/.single()` en una página pública: el visitante no puede leer, la llamada falla
 *    aunque la fila entre. Se quita la lectura (la reparación deja sólo `{ error }`).
 *  - 'status-no-default' / 'send-server-default' (aviso): estatus sin default, o default que no es constante.
 *  - 'unverifiable' (aviso, no bloquea): el objeto se arma en otro lado, o la columna no está en las migraciones.
 *
 * shortcut: sólo `create table` (no `alter … add column not null references` ni
 * `foreign key (…)` de tabla) y `.from('literal')`; lo demás no se ve, subir si aparece.
 */
import { norm, parenBody, splitTop, stripSqlComments, lineOf, writesInCode, dynamicFromCalls } from './columnContract.js';

const MIGRATION = /^supabase\/migrations\/.+\.sql$/;
const PUBLIC_CODE = /^src\/.+\.(tsx?|jsx?)$/;
const NOT_PUBLIC = /\/(admin|cliente)\/|^src\/modules\//;
const NOT_COLUMNS = /^(constraint|primary|unique|check|foreign|exclude|like)$/i;
// Valores que el servidor calcula: la base no los pone con un default y el visitante no debe mandarlos → función.
const COMPUTED = new Set(['total', 'subtotal', 'monto', 'amount', 'precio', 'price', 'descuento', 'discount', 'disponibilidad', 'availability', 'stock']);
// Nombres que PUEDEN ser un estatus fijado por la base. El nombre sólo da la sospecha ("estado" también es la
// entidad federativa): lo decide la columna en la migración (default o enum/check) → ver `statusFieldIssue`.
const STATUS_NAMES = new Set(['estado', 'status', 'approved', 'aprobado', 'role', 'rol', 'created_at', 'updated_at']);

/** El default de la columna si es una constante (texto, número, booleano); null si no hay o es una función (now(), uuid). */
export function constantDefault(part) {
  const m = /\bdefault\s+('(?:[^']|'')*'|-?\d+(?:\.\d+)?|true|false)(?:\s*::\s*[\w."\[\]]+)?(?=[\s,)]|$)/i.exec(part);
  return m ? m[1] : null;
}

// Entidades federativas de México (sin acentos, minúsculas): una lista cerrada de ellas (check … in, enum) es un
// dato del visitante, no un estatus. Se decide por los VALORES de la lista, no por el nombre de la columna.
const MX_STATES = new Set([
  'aguascalientes', 'baja california', 'baja california sur', 'campeche', 'chiapas', 'chihuahua', 'ciudad de mexico', 'cdmx',
  'coahuila', 'colima', 'durango', 'guanajuato', 'guerrero', 'hidalgo', 'jalisco', 'mexico', 'estado de mexico', 'edomex',
  'michoacan', 'morelos', 'nayarit', 'nuevo leon', 'oaxaca', 'puebla', 'queretaro', 'quintana roo', 'san luis potosi',
  'sinaloa', 'sonora', 'tabasco', 'tamaulipas', 'tlaxcala', 'veracruz', 'yucatan', 'zacatecas',
  'bc', 'bcs', 'nl', 'slp', 'qro', 'qroo', 'gto', 'jal', 'pue', 'oax', 'chis', 'mich', 'son', 'sin', 'tab', 'tamps', 'ver', 'yuc', 'zac',
]);
const plain = (v) => String(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const quotedValues = (text) => [...String(text).matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1]);
/** ¿La lista de valores permitidos es de entidades federativas (3 o más)? */
export const looksLikeStates = (values) => values.filter((v) => MX_STATES.has(plain(v))).length >= 3;

const migrationsOf = (files) =>
  files.filter(([p, c]) => MIGRATION.test(p) && typeof c === 'string').sort(([a], [b]) => a.localeCompare(b));

/**
 * Por tabla: columnas obligatorias (not null, sin default; con la tabla a la que apuntan si la hay) y, de cada
 * columna, si tiene default y si es un estatus (check … in (…) o enum de las migraciones).
 */
export function tableSchemas(files) {
  const tables = new Map();
  const enums = new Map(); // nombre del tipo → etiquetas
  for (const [, raw] of migrationsOf(files)) {
    for (const e of stripSqlComments(raw).matchAll(/\bcreate\s+type\s+("[^"]+"|[\w.]+)\s+as\s+enum\s*\(([^)]*)\)/gi)) enums.set(norm(e[1]), quotedValues(e[2]));
  }
  for (const [, raw] of migrationsOf(files)) {
    const sql = stripSqlComments(raw);
    const createRe = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?("[^"]+"|[\w.]+)\s*\(/gi;
    let m;
    while ((m = createRe.exec(sql))) {
      const block = parenBody(sql, m.index + m[0].length - 1);
      if (!block) continue;
      const required = [];
      const cols = new Map();
      const parts = splitTop(block.body);
      for (const part of parts) {
        const col = part.split(/\s+/)[0];
        if (!col || NOT_COLUMNS.test(col)) continue;
        const type = norm(part.split(/\s+/)[1] ?? '');
        const inline = /\bcheck\s*\(([^)]*\bin\s*\((?:[^()]|\([^()]*\))*\))/i.exec(part);
        const values = enums.has(type) ? enums.get(type) : inline ? quotedValues(inline[1]) : null;
        const refTo = /\breferences\s+("[^"]+"|[\w.]+)/i.exec(part);
        cols.set(norm(col), {
          // type y values los usa el panel de admin automático (adminPanel.js): cómo mostrar la columna y qué estados ofrecer.
          type, values: values !== null && !looksLikeStates(values) ? values : null,
          hasDefault: /\bdefault\b/i.test(part), defaultLiteral: constantDefault(part), isStatus: values !== null && !looksLikeStates(values),
          // A quién apunta (para saber si una columna lleva al usuario de auth.users) y si es la llave primaria.
          refAuthUsers: /\breferences\s+"?auth"?\s*\./i.test(part), refTable: refTo ? norm(refTo[1]) : null, isPk: /\bprimary\s+key\b/i.test(part),
        });
        if (!/\bnot\s+null\b/i.test(part) || /\b(default|generated|primary\s+key)\b/i.test(part)) continue;
        const ref = /\breferences\s+("[^"]+"|[\w.]+)/i.exec(part);
        required.push({ column: norm(col), ref: ref ? norm(ref[1]) : null });
      }
      for (const part of parts) {
        const c = /\bcheck\s*\(\s*"?(\w+)"?\s+in\s*\(((?:[^()]|\([^()]*\))*)\)/i.exec(part);
        if (c && cols.has(norm(c[1])) && !looksLikeStates(quotedValues(c[2]))) Object.assign(cols.get(norm(c[1])), { isStatus: true, values: quotedValues(c[2]) });
      }
      tables.set(norm(m[1]), { required, cols });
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

/**
 * ¿Qué pasa con una columna que el formulario manda? Lo decide la columna en la migración, no el nombre:
 *  - estatus (enum o check … in) con default constante → 'send-fixed-field': la base lo fija, se quita del formulario;
 *  - estatus sin default → 'status-no-default' (la reparación con IA agrega default y with check);
 *  - default no constante (now(), uuid) → 'send-server-default' (aviso: no se puede fijar con igualdad);
 *  - cualquier otra (el estado de una dirección, aunque tenga default) → null: es dato del visitante.
 */
function statusFieldIssue(info) {
  if (info.isStatus) return info.defaultLiteral !== null ? 'send-fixed-field' : info.hasDefault ? null : 'status-no-default';
  return info.hasDefault && info.defaultLiteral === null ? 'send-server-default' : null;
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
 * @returns {{ kind: 'must-be-function' | 'public-mutation' | 'fake-fallback' | 'send-fixed-field' | 'status-no-default' | 'send-server-default' | 'unverifiable', path: string, line: number, table: string, detail: string }[]}
 */
export function findPublicFormIssues(files, opts = {}) {
  const all = [...files];
  const only = opts.onlyPaths ? new Set(opts.onlyPaths) : null;
  const schemas = tableSchemas(all);
  const anonOpen = anonWritableTables(all);
  const out = [];
  for (const [path, content] of all) {
    if (!PUBLIC_CODE.test(path) || NOT_PUBLIC.test(path) || typeof content !== 'string') continue;
    if (only && !only.has(path)) continue;
    out.push(...fakeFallbacks(path, content));
    for (const d of dynamicFromCalls(content)) {
      // La tabla se arma en el código: si escribe, no se puede revisar y no se da por buena.
      if (/\.(insert|update|upsert|delete)\(/.test(d.chain)) out.push({ kind: 'unverifiable', path, line: d.line, table: '', detail: 'from(variable)' });
    }
    const writes = writesInCode(content);
    const inserted = new Set(writes.filter((w) => w.op === 'insert' || w.op === 'upsert').map((w) => w.table));
    for (const w of writes) {
      const at = { path, line: w.line, table: w.table };
      if (w.op === 'update' || w.op === 'delete') {
        out.push({ kind: 'public-mutation', ...at, detail: w.op });
        continue;
      }
      // El visitante no tiene política de lectura: pedir la fila de vuelta falla aunque el insert entre (lead perdido).
      if (w.readsBack) out.push({ kind: 'insert-read-back', ...at, detail: w.op });
      if (!w.keys || w.spread) {
        out.push({ kind: 'unverifiable', ...at, detail: w.op });
        continue;
      }
      const why = [];
      if (inserted.size > 1) why.push(`escribe en varias tablas (${[...inserted].join(', ')})`);
      const blocked = (schemas.get(w.table)?.required ?? []).filter((r) => r.ref && !anonOpen.has(r.ref));
      if (blocked.length) why.push(`${blocked.map((r) => `${r.column} → ${r.ref}`).join(', ')} es obligatoria y apunta a una tabla cerrada a visitantes`);
      const computed = w.keys.filter((k) => COMPUTED.has(k.toLowerCase()));
      if (computed.length) why.push(`manda ${computed.join(', ')}, que debe calcular el servidor`);
      if (why.length) out.push({ kind: 'must-be-function', ...at, detail: why.join('; ') });
      for (const k of w.keys) {
        const lk = k.toLowerCase();
        const info = schemas.get(w.table)?.cols.get(lk);
        // Columna que no conocemos: sólo se avisa si el nombre suena a estatus; el resto es dato del visitante.
        if (!info) { if (STATUS_NAMES.has(lk)) out.push({ kind: 'unverifiable', ...at, detail: k }); continue; }
        const kind = statusFieldIssue(info);
        if (kind === 'send-server-default' && !STATUS_NAMES.has(lk)) continue; // fecha con default: dato legítimo
        if (kind) out.push({ kind, ...at, detail: k });
      }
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

/** Mensaje para el reparador: la base ya fija ese estatus (default + política), el formulario no debe mandarlo. */
export function fixedFieldMessage(i) {
  return `${i.path}(${i.line},0): error CONTRACT: the form sends "${i.detail}" to table "${i.table}", but the database fixes ` +
    'that value itself (default + policy), so a visitor must never choose it. Remove the key "' + i.detail + '" from the object ' +
    'passed to insert (and from the form state / zod schema / TypeScript type if nothing else uses it). Do not add it anywhere else.';
}

/** Mensaje para el reparador: un visitante no puede leer lo que acaba de insertar. */
export function insertReadBackMessage(i) {
  return `${i.path}(${i.line},0): error CONTRACT: the form reads the row back after inserting into "${i.table}" (.select() / .single()), but visitors have no read policy, so the call fails even though the row is saved. ` +
    'Remove the .select()/.single()/.maybeSingle() after the insert and use only the error from the result ({ error }); do not use the returned data.';
}
