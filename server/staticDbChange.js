// D2 (2026-11-14): el chat crea tablas en la base de un sitio importado SIN que el modelo escriba SQL.
// El modelo describe el cambio en un formato cerrado (DB_CHANGE … END_DB_CHANGE, un objeto JSON); aquí se VALIDA y el servidor arma el SQL.
// Nada de lo que escribe el modelo llega a la base como texto: los nombres pasan una regla estricta y se escapan; los valores se escapan.
// Formato: { create_tables: [{ name, access, columns: [{ name, type, required?, max_length?, references? }] }],
//            add_columns:   [{ table, columns: [...] }],
//            insert_rows:   [{ table, rows: [objeto, …] }] }. No existe borrar, renombrar, cambiar tipos ni cambiar el acceso.

export const DB_LIMITS = { newTables: 3, tables: 20, columns: 30, rows: 100, rowBytes: 4096, textDefault: 2000, textMax: 10000 };
export const DB_TYPES = ['text', 'integer', 'numeric', 'boolean', 'date', 'timestamptz', 'jsonb', 'uuid'];
export const DB_ACCESS = ['catalog', 'inbox', 'private', 'user', 'members'];   // D3: 'user' (cada quien ve lo suyo) y 'members' (solo quien inició sesión)
export const NO_BASE_MESSAGE = 'Primero activa la base de datos en Ajustes → Base de datos.';
export const DB_MARK = 'wyrd:read=public';
// D4: administradores del sitio. Un solo rol ('admin'); cada tabla decide qué pueden hacer: nada, leer todo o administrarlo.
export const ADMIN_LEVELS = ['none', 'read', 'manage'];
const adminRank = (l) => ADMIN_LEVELS.indexOf(l);

/**
 * Encender roles (idempotente; SQL propio del servidor, el modelo nunca lo escribe).
 * wyrd_roles: solo SE LEE la fila propia; nadie escribe desde el navegador (ni siquiera con regla: se le quitan los permisos de escritura).
 * wyrd_is_admin(): security definer lee wyrd_roles saltando su protección por fila (por eso no hay círculo: la regla de wyrd_roles
 * compara user_id = auth.uid() y NO llama a la función). search_path vacío: nada se resuelve por un esquema que otro pueda crear.
 */
export const ROLES_SQL = `create table if not exists public.wyrd_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role = 'admin'),
  created_at timestamptz default now()
);
alter table public.wyrd_roles enable row level security;
revoke all on public.wyrd_roles from public, anon, authenticated;
grant select on public.wyrd_roles to authenticated;
drop policy if exists wyrd_roles_self_read on public.wyrd_roles;
create policy wyrd_roles_self_read on public.wyrd_roles for select to authenticated using (user_id = (select auth.uid()));
create or replace function public.wyrd_is_admin() returns boolean language sql stable security definer set search_path = ''
as $wyrd_fn$ select exists (select 1 from public.wyrd_roles r where r.user_id = (select auth.uid()) and r.role = 'admin') $wyrd_fn$;
revoke all on function public.wyrd_is_admin() from public, anon;
grant execute on function public.wyrd_is_admin() to authenticated;`;

/** Nivel de administradores de una tabla, según la marca de su comentario. */
export function adminOf(comment) {
  const m = /wyrd:admin=(read|manage)/.exec(String(comment ?? ''));
  return m ? m[1] : 'none';
}

/** Reglas de administrador de una tabla + marca en su comentario (conserva el resto del comentario). Quita las anteriores primero. */
export function adminSql(name, level) {
  const q = `public.${quoteIdent(name)}`;
  const out = ['select', 'insert', 'update', 'delete'].map((a) => `drop policy if exists wyrd_admin_${a} on ${q};`);
  const using = 'public.wyrd_is_admin()';
  if (level !== 'none') out.push(`create policy wyrd_admin_select on ${q} for select to authenticated using (${using});`);
  if (level === 'manage') {
    out.push(`create policy wyrd_admin_insert on ${q} for insert to authenticated with check (${using});`);
    out.push(`create policy wyrd_admin_update on ${q} for update to authenticated using (${using}) with check (${using});`);
    out.push(`create policy wyrd_admin_delete on ${q} for delete to authenticated using (${using});`);
  }
  const mark = level === 'none' ? '' : ` wyrd:admin=${level}`;
  out.push(`do $wyrd_c$ begin execute format('comment on table %s is %L', ${lit(q)}, trim(regexp_replace(coalesce(obj_description(${lit(q)}::regclass, 'pg_class'), ''), '\\s*wyrd:admin=\\w+', '', 'g')) || ${lit(mark)}); end $wyrd_c$;`);
  return out.join('\n');
}

const NAME_RE = /^[a-z][a-z0-9_]{0,39}$/;
// Palabras reservadas de Postgres (más algunas que estorban como nombre): un nombre así necesitaría comillas y no vale la pena.
const RESERVED = new Set(('all analyse analyze and any array as asc asymmetric authorization binary both case cast check collate collation column concurrently constraint ' +
  'create cross current_catalog current_date current_role current_schema current_time current_timestamp current_user default deferrable desc distinct do else end except ' +
  'false fetch for foreign freeze from full grant group having ilike in initially inner intersect into is isnull join lateral leading left like limit localtime localtimestamp ' +
  'natural not notnull null offset on only or order outer overlaps placing primary references returning right select session_user similar some symmetric table tablesample ' +
  'then to trailing true union unique user using variadic verbose when where window with index view role schema public auth storage').split(/\s+/));

// Los nombres que crea D2 ya pasaron NAME_RE; los de tablas hechas a mano (SQL) pueden traer cualquier cosa: las comillas se duplican (= format('%I')).
const quoteIdent = (n) => `"${String(n).replace(/"/g, '""')}"`;

function nameError(kind, name, { table = false } = {}) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) return `${kind} name "${String(name).slice(0, 60)}" is not valid: use lowercase letters, digits and _, starting with a letter (max 40).`;
  if (RESERVED.has(name)) return `${kind} name "${name}" is a reserved SQL word; choose another.`;
  if (table && (name.startsWith('pg_') || name.startsWith('wyrd_'))) return `${kind} name "${name}" cannot start with pg_ or wyrd_.`;
  return null;
}

/** Texto de la base → tipo de D2 (o 'other'): lo que devuelve format_type() en el esquema leído. */
export function normalizeType(pgType) {
  const t = String(pgType).toLowerCase();
  if (t === 'text' || t.startsWith('character')) return 'text';
  if (t === 'integer' || t === 'bigint' || t === 'smallint') return 'integer';
  if (t.startsWith('numeric')) return 'numeric';
  if (t === 'boolean') return 'boolean';
  if (t === 'date') return 'date';
  if (t.startsWith('timestamp with time zone')) return 'timestamptz';
  if (t === 'jsonb') return 'jsonb';
  if (t === 'uuid') return 'uuid';
  return 'other';
}

/** Modo de una tabla: la marca de su comentario manda; si no hay, por sus reglas (la de lectura gana a la de envío). */
export function accessOf({ comment, has_read, has_insert, has_user, has_members }) {
  const m = /wyrd:access=(catalog|inbox|private|user|members)/.exec(String(comment ?? ''));
  if (m) return m[1];
  if (has_read || String(comment ?? '').includes(DB_MARK)) return 'catalog';
  if (has_user) return 'user';
  if (has_members) return 'members';
  return has_insert ? 'inbox' : 'private';
}

/** Consulta de solo lectura del esquema público: tablas, columnas (tipo, obligatoria) y lo necesario para el modo de acceso. */
export const SCHEMA_QUERY = `
select c.relname as table_name,
       obj_description(c.oid, 'pg_class') as comment,
       exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname='wyrd_public_read') as has_read,
       exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname='wyrd_public_insert') as has_insert,
       exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname='wyrd_user_select') as has_user,
       exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname='wyrd_members_read') as has_members,
       (select coalesce(jsonb_agg(jsonb_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod), 'required', (a.attnotnull and not a.atthasdef)) order by a.attnum), '[]'::jsonb)
          from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname`;

/**
 * Filas de SCHEMA_QUERY → [{ name, access, admin, columns: [{ name, type, required }] }].
 * D4: las tablas wyrd_* son del servidor (roles): NO entran a la lista, así ninguna herramienta del modelo ni del dueño las encuentra.
 * `rolesOn` (propiedad del arreglo, no sale en JSON) dice si wyrd_roles existe.
 */
export function shapeSchema(rows) {
  const all = Array.isArray(rows) ? rows : [];
  const out = all.filter((r) => !String(r.table_name).startsWith('wyrd_')).map((r) => ({
    name: r.table_name,
    access: accessOf(r),
    admin: adminOf(r.comment),
    columns: (Array.isArray(r.columns) ? r.columns : []).map((c) => ({ name: c.name, type: normalizeType(c.type), required: Boolean(c.required) })),
  }));
  Object.defineProperty(out, 'rolesOn', { value: all.some((r) => r.table_name === 'wyrd_roles'), enumerable: false });
  return out;
}

/** Bloque «DB_CHANGE: {json} END_DB_CHANGE» de la respuesta → { present, change, errors }. */
export function parseDbChange(text) {
  const headers = (String(text).match(/^DB_CHANGE:/gm) ?? []).length;
  if (headers === 0) return { present: false, change: null, errors: [] };
  const m = /^DB_CHANGE:[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*END_DB_CHANGE[ \t]*$/m.exec(text);
  if (!m) return { present: true, change: null, errors: ['Every DB_CHANGE block must end with END_DB_CHANGE.'] };
  if (headers > 1) return { present: true, change: null, errors: ['Send ONE DB_CHANGE block with everything in it.'] };
  let obj;
  try { obj = JSON.parse(m[1].replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')); } catch { return { present: true, change: null, errors: ['DB_CHANGE: the JSON is not valid.'] }; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { present: true, change: null, errors: ['DB_CHANGE: the body must be a JSON object.'] };
  return { present: true, change: obj, errors: [] };
}

// ---- Literales: el servidor los escapa; el modelo nunca pega texto en el SQL ----
const lit = (s) => `E'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUM_RE = /^-?\d+(\.\d+)?$/;

/** Valida un valor contra su columna → { sql } | { error }. */
function valueSql(table, col, v) {
  const at = `${table}.${col.name}`;
  if (v === null) return col.required ? { error: `${at} is required; it cannot be null.` } : { sql: 'null' };
  switch (col.type) {
    case 'text': {
      if (typeof v !== 'string') return { error: `${at} must be text.` };
      if (v.includes('\u0000')) return { error: `${at} has an invalid character.` };
      const max = col.max_length ?? DB_LIMITS.textDefault;
      if (v.length > max) return { error: `${at} is longer than ${max} characters.` };
      return { sql: lit(v) };
    }
    case 'integer': return Number.isSafeInteger(v) ? { sql: String(v) } : { error: `${at} must be an integer.` };
    case 'numeric': {
      const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' && NUM_RE.test(v) ? v : null;
      return s !== null && !/e/i.test(s) ? { sql: s } : { error: `${at} must be a plain number.` };
    }
    case 'boolean': return typeof v === 'boolean' ? { sql: v ? 'true' : 'false' } : { error: `${at} must be true or false.` };
    case 'date': return typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v)) ? { sql: `${lit(v)}::date` } : { error: `${at} must be a date YYYY-MM-DD.` };
    case 'timestamptz': return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v)) && !v.includes("'") ? { sql: `${lit(v)}::timestamptz` } : { error: `${at} must be an ISO date-time.` };
    case 'uuid': return typeof v === 'string' && UUID_RE.test(v) ? { sql: `${lit(v)}::uuid` } : { error: `${at} must be a uuid.` };
    case 'jsonb': {
      const j = JSON.stringify(v);
      return j.includes('\\u0000') ? { error: `${at} has an invalid character.` } : { sql: `${lit(j)}::jsonb` };
    }
    default: return { error: `${at} has a column type that cannot be filled from the chat.` };
  }
}

/**
 * B (2026-11-14): el dueño cambia UNA celda de una fila que ya existe (Ajustes → Base de datos → Tablas). Nada que ver con el modelo.
 * Reglas: la tabla existe y no es un Buzón (son registros de lo que enviaron los visitantes), la columna existe y no es id ni created_at,
 * el valor cuadra con el tipo, y la fila se identifica por su id (uuid). → { sql, type } | { error, code, type? }
 */
export function planCellUpdate({ table, id, column, value }, schema) {
  const bad = (code, error, type) => ({ error, code, ...(type ? { type } : {}) });
  const t = schema.find((x) => x.name === table);
  if (!t) return bad('NO_TABLE', `table "${String(table).slice(0, 60)}" does not exist.`);
  if (t.access === 'inbox' || t.access === 'user') return bad('READ_ONLY', `${t.access} tables are read-only here: they hold what visitors sent or what belongs to each user.`);
  if (typeof id !== 'string' || !UUID_RE.test(id)) return bad('BAD_ROW', 'the row id is not valid.');
  const col = t.columns.find((c) => c.name === column);
  if (!col || column === 'id' || column === 'created_at') return bad('NO_COLUMN', `column "${String(column).slice(0, 60)}" does not exist or cannot be changed.`);
  const v = valueSql(table, { ...col, max_length: DB_LIMITS.textMax }, value);
  if (v.error) return bad('INVALID_VALUE', v.error, col.type);
  if (value !== null && Buffer.byteLength(JSON.stringify(value), 'utf8') > DB_LIMITS.rowBytes) return bad('INVALID_VALUE', `the value can weigh at most ${DB_LIMITS.rowBytes / 1024} KB.`, col.type);
  const where = `id = ${lit(id)}::uuid`;
  return { sql: `update public.${quoteIdent(table)} set ${quoteIdent(column)} = ${v.sql} where ${where};`, existsSql: `select id from public.${quoteIdent(table)} where ${where}`, type: col.type };
}

// B5.1: el editor LEE y CAMBIA filas que ya existen, pero solo de tablas Catálogo y Privada (las demás guardan datos de visitantes).
export const ROW_LIMITS = { read: 50, cell: 500, update: 50 };
const MODEL_ROW_MODES = new Set(['catalog', 'private']);
const PROTECTED_COLUMNS = new Set(['id', 'created_at', 'user_id']);

/** read_rows: → { error } | { readable: false, columns, countSql } | { readable: true, columns, sql }. */
export function planRowsRead({ table, limit } = {}, schema) {
  const t = schema.find((x) => x.name === table);
  if (!t) return { error: `table "${String(table).slice(0, 60)}" does not exist.` };
  const columns = t.columns.map((c) => `${c.name} ${c.type}`);
  if (!MODEL_ROW_MODES.has(t.access)) return { readable: false, table: t.name, columns, countSql: `select count(*)::int as n from public.${quoteIdent(t.name)}` };
  const n = Number.isInteger(limit) && limit >= 1 ? Math.min(limit, ROW_LIMITS.read) : ROW_LIMITS.read;
  const order = t.columns.some((c) => c.name === 'created_at') ? ' order by created_at, id' : '';
  return { readable: true, table: t.name, columns, sql: `select * from public.${quoteIdent(t.name)}${order} limit ${n}` };
}

/** update_rows: valida con las reglas de la celda (planCellUpdate) y arma el SQL. → { errors, sql, ids, existsSql, table } */
export function planRowUpdates({ table, changes } = {}, schema) {
  const errors = [];
  const t = schema.find((x) => x.name === table);
  if (!t) return { errors: [`table "${String(table).slice(0, 60)}" does not exist.`], sql: '', ids: [] };
  if (!MODEL_ROW_MODES.has(t.access)) return { errors: [`${t.access} tables hold data from visitors: they cannot be changed from the editor.`], sql: '', ids: [] };
  if (!Array.isArray(changes) || changes.length === 0) return { errors: ['changes must be a non-empty array of { id, set }.'], sql: '', ids: [] };
  if (changes.length > ROW_LIMITS.update) return { errors: [`At most ${ROW_LIMITS.update} rows per task.`], sql: '', ids: [] };
  const statements = [];
  const ids = [];
  changes.forEach((c, i) => {
    const at = `changes[${i}]`;
    if (!c || typeof c !== 'object' || typeof c.set !== 'object' || !c.set || Array.isArray(c.set) || Object.keys(c.set).length === 0) { errors.push(`${at}: needs "id" and a non-empty "set" object.`); return; }
    if (typeof c.id !== 'string' || !UUID_RE.test(c.id)) { errors.push(`${at}: the row id is not valid.`); return; }
    for (const [column, value] of Object.entries(c.set)) {
      if (PROTECTED_COLUMNS.has(column)) { errors.push(`${at}: "${column}" cannot be changed.`); continue; }
      const p = planCellUpdate({ table, id: c.id, column, value }, schema);
      if (p.error) errors.push(`${at}.${column}: ${p.error}`); else statements.push(p.sql);
    }
    if (!ids.includes(c.id)) ids.push(c.id);
  });
  if (errors.length) return { errors, sql: '', ids: [] };
  const inIds = `id in (${ids.map((x) => `${lit(x)}::uuid`).join(', ')})`;
  // beforeSql (B-2): las filas tal como están, para devolver cómo estaban antes del cambio.
  return { errors: [], sql: statements.join('\n'), ids, table, existsSql: `select id::text as id from public.${quoteIdent(table)} where ${inIds}`, beforeSql: `select * from public.${quoteIdent(table)} where ${inIds}` };
}

/** Valida una lista de columnas del modelo. → { errors, cols: [{ name, type, required, max_length, references }] } */
function checkColumns(where, list, taken, { allowRequired }) {
  const errors = [];
  const cols = [];
  if (!Array.isArray(list) || list.length === 0) return { errors: [`${where}: columns must be a non-empty array.`], cols };
  for (const c of list) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) { errors.push(`${where}: each column must be an object.`); continue; }
    const bad = nameError('Column', c.name);
    if (bad) { errors.push(`${where}: ${bad}`); continue; }
    if (c.name === 'id' || c.name === 'created_at') { errors.push(`${where}: "${c.name}" is added automatically; do not declare it.`); continue; }
    if (taken.has(c.name)) { errors.push(`${where}: column "${c.name}" already exists or is repeated.`); continue; }
    if (!DB_TYPES.includes(c.type)) { errors.push(`${where}.${c.name}: type must be one of ${DB_TYPES.join(', ')}.`); continue; }
    if (c.required !== undefined && typeof c.required !== 'boolean') { errors.push(`${where}.${c.name}: required must be true or false.`); continue; }
    if (c.required && !allowRequired) { errors.push(`${where}.${c.name}: a column added to an existing table cannot be required (it may already have rows).`); continue; }
    if (c.max_length !== undefined && (c.type !== 'text' || !Number.isInteger(c.max_length) || c.max_length < 1 || c.max_length > DB_LIMITS.textMax)) { errors.push(`${where}.${c.name}: max_length applies to text only, an integer from 1 to ${DB_LIMITS.textMax}.`); continue; }
    if (c.references !== undefined && (c.type !== 'uuid' || typeof c.references !== 'string')) { errors.push(`${where}.${c.name}: references needs a uuid column and a table name.`); continue; }
    taken.add(c.name);
    cols.push({ name: c.name, type: c.type, required: Boolean(c.required), max_length: c.type === 'text' ? (c.max_length ?? DB_LIMITS.textDefault) : undefined, references: c.references });
  }
  return { errors, cols };
}

const columnSql = (c) => {
  const parts = [quoteIdent(c.name), c.type];
  if (c.required) parts.push('not null');
  if (c.type === 'text') parts.push(`check (char_length(${quoteIdent(c.name)}) <= ${c.max_length})`);
  if (c.references) parts.push(`references public.${quoteIdent(c.references)}(id)`);
  return parts.join(' ');
};

/**
 * Valida el cambio contra el esquema actual y arma el SQL. `schema`: de shapeSchema(). Todo o nada: con un solo error no hay SQL.
 * → { errors, sql, changed: [{ table, action }] }   (action: 'created' | 'columns_added' | 'rows_added')
 */
export function planDbChange(change, schema, { accountsOn = false } = {}) {
  const errors = [];
  const known = new Set(Object.keys(change ?? {}));
  for (const k of known) if (!['create_tables', 'add_columns', 'insert_rows', 'accounts', 'roles', 'set_admin_access'].includes(k)) errors.push(`DB_CHANGE: "${k}" is not allowed. Only create_tables, add_columns, insert_rows, accounts, roles and set_admin_access exist.`);
  if (change?.accounts !== undefined && change.accounts !== true) errors.push('DB_CHANGE.accounts can only be true (it turns accounts on; there is no way to turn them off from the chat).');
  if (change?.roles !== undefined && change.roles !== true) errors.push('DB_CHANGE.roles can only be true (it turns administrator roles on; there is no way to turn them off from the chat).');
  const accounts = change?.accounts === true;
  const roles = change?.roles === true;
  const arr = (k) => (change?.[k] === undefined ? [] : Array.isArray(change[k]) ? change[k] : (errors.push(`DB_CHANGE.${k} must be an array.`), []));
  const creates = arr('create_tables');
  const adds = arr('add_columns');
  const inserts = arr('insert_rows');
  const raises = arr('set_admin_access');
  if (creates.length + adds.length + inserts.length + raises.length === 0 && !accounts && !roles && errors.length === 0) errors.push('DB_CHANGE is empty.');
  // Administradores: sin "roles": true en el MISMO cambio no hay reglas de administrador (aunque ya estén encendidos), y necesitan cuentas.
  const usesAdmin = raises.length > 0 || creates.some((t) => t && t.admin_access !== undefined && t.admin_access !== 'none');
  if (usesAdmin && !roles) errors.push('Using admin_access or set_admin_access needs "roles": true in the same DB_CHANGE.');
  if ((usesAdmin || roles) && !accounts && !accountsOn) errors.push('Administrator roles need accounts: include "accounts": true in the same DB_CHANGE.');
  // Una tabla de usuarios o de miembros no tiene sentido sin cuentas: tiene que venir encendido en el MISMO cambio.
  if (!accounts && creates.some((t) => t && (t.access === 'user' || t.access === 'members'))) errors.push('Creating a "user" or "members" table needs "accounts": true in the same DB_CHANGE.');

  const tables = new Map(schema.map((t) => [t.name, { name: t.name, access: t.access, admin: t.admin ?? 'none', cols: t.columns.map((c) => ({ ...c })), existing: true }]));
  const statements = [];
  const changed = [];

  if (creates.length > DB_LIMITS.newTables) errors.push(`At most ${DB_LIMITS.newTables} new tables per message.`);
  if (schema.length + creates.length > DB_LIMITS.tables) errors.push(`A site can have at most ${DB_LIMITS.tables} tables.`);

  // 1) tablas nuevas (las referencias pueden apuntar a otra del mismo cambio: se resuelven con todos los nombres ya reunidos)
  const newNames = new Set();
  for (const t of creates) {
    const bad = t && typeof t === 'object' ? nameError('Table', t.name, { table: true }) : 'create_tables: each table must be an object.';
    if (bad) { errors.push(bad); continue; }
    if (tables.has(t.name) || newNames.has(t.name)) { errors.push(`Table "${t.name}" already exists or is repeated.`); continue; }
    newNames.add(t.name);
  }
  // Una tabla que referencia a otra NUEVA se crea después de ella (si se piden en el orden contrario o en ciclo, se reordena o se rechaza).
  const pending = creates.filter((t) => t && typeof t === 'object' && newNames.has(t.name));
  const ordered = [];
  while (pending.length) {
    const i = pending.findIndex((t) => (Array.isArray(t.columns) ? t.columns : []).every((c) => !c || !newNames.has(c.references) || c.references === t.name || ordered.some((o) => o.name === c.references)));
    if (i < 0) { errors.push('create_tables: the tables reference each other in a cycle.'); break; }
    ordered.push(...pending.splice(i, 1));
  }
  for (const t of ordered) {
    if (!DB_ACCESS.includes(t.access)) { errors.push(`${t.name}: access must be one of ${DB_ACCESS.join(', ')}.`); continue; }
    if (t.admin_access !== undefined && !ADMIN_LEVELS.includes(t.admin_access)) { errors.push(`${t.name}: admin_access must be one of ${ADMIN_LEVELS.join(', ')}.`); continue; }
    // En una tabla de usuarios la columna user_id la agrega el servidor: el modelo no la declara.
    const { errors: ce, cols } = checkColumns(t.name, t.columns, new Set(t.access === 'user' ? ['user_id'] : []), { allowRequired: true });
    errors.push(...ce.map((e) => (t.access === 'user' && /"user_id" already exists/.test(e) ? `${t.name}: user_id is added automatically in a "user" table; do not declare it.` : e)));
    if (cols.length > DB_LIMITS.columns) errors.push(`${t.name}: at most ${DB_LIMITS.columns} columns per table.`);
    for (const c of cols) if (c.references && !(tables.has(c.references) || newNames.has(c.references))) errors.push(`${t.name}.${c.name}: references "${c.references}", which does not exist and is not created in this change.`);
    if (ce.length) continue;
    const q = quoteIdent(t.name);
    const mark = t.access === 'catalog' ? `wyrd:access=catalog ${DB_MARK}` : `wyrd:access=${t.access}`;
    const sql = [
      `create table public.${q} (\n  id uuid primary key default gen_random_uuid(),\n  created_at timestamptz default now()${t.access === 'user' ? ',\n  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade' : ''}${cols.map((c) => `,\n  ${columnSql(c)}`).join('')}\n);`,
      `alter table public.${q} enable row level security;`,
      `comment on table public.${q} is ${lit(mark)};`,
    ];
    // Catálogo: lectura pública. Buzón: solo envío. Privada: sin reglas. Nunca update ni delete para visitantes.
    if (t.access === 'catalog') sql.push(`create policy wyrd_public_read on public.${q} for select to anon, authenticated using (true);`);
    if (t.access === 'inbox') sql.push(`create policy wyrd_public_insert on public.${q} for insert to anon, authenticated with check (true);`);
    // De cada usuario: solo quien inició sesión y solo lo suyo. Nada para anon. Solo miembros: leer, sin escribir desde el sitio.
    if (t.access === 'user') {
      sql.push(`create policy wyrd_user_select on public.${q} for select to authenticated using (user_id = auth.uid());`);
      sql.push(`create policy wyrd_user_insert on public.${q} for insert to authenticated with check (user_id = auth.uid());`);
      sql.push(`create policy wyrd_user_update on public.${q} for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());`);
      sql.push(`create policy wyrd_user_delete on public.${q} for delete to authenticated using (user_id = auth.uid());`);
    }
    if (t.access === 'members') sql.push(`create policy wyrd_members_read on public.${q} for select to authenticated using (true);`);
    if (t.admin_access && t.admin_access !== 'none') sql.push(adminSql(t.name, t.admin_access));
    statements.push(sql.join('\n'));
    tables.set(t.name, { name: t.name, access: t.access, admin: t.admin_access ?? 'none', cols: [{ name: 'id', type: 'uuid', required: false }, { name: 'created_at', type: 'timestamptz', required: false }, ...(t.access === 'user' ? [{ name: 'user_id', type: 'uuid', required: false }] : []), ...cols], existing: false });
    changed.push({ table: t.name, action: 'created' });
  }

  // 2) columnas nuevas en tablas que ya existen
  for (const a of adds) {
    if (!a || typeof a !== 'object') { errors.push('add_columns: each item must be an object.'); continue; }
    const t = tables.get(a.table);
    if (!t || !t.existing) { errors.push(`add_columns: table "${a.table}" does not exist (new tables take all their columns in create_tables).`); continue; }
    const taken = new Set(t.cols.map((c) => c.name));
    const { errors: ce, cols } = checkColumns(a.table, a.columns, taken, { allowRequired: false });
    errors.push(...ce);
    if (t.cols.length + cols.length > DB_LIMITS.columns + 2) errors.push(`${a.table}: at most ${DB_LIMITS.columns} columns per table.`);
    for (const c of cols) if (c.references && !(tables.has(c.references) || newNames.has(c.references))) errors.push(`${a.table}.${c.name}: references "${c.references}", which does not exist.`);
    if (ce.length) continue;
    statements.push(cols.map((c) => `alter table public.${quoteIdent(a.table)} add column ${columnSql(c)};`).join('\n'));
    t.cols.push(...cols);
    changed.push({ table: a.table, action: 'columns_added' });
  }

  // 2b) subir el nivel de administradores en tablas que ya existen (bajarlo solo desde Ajustes)
  const raised = new Set();
  for (const r of raises) {
    if (!r || typeof r !== 'object') { errors.push('set_admin_access: each item must be an object { table, level }.'); continue; }
    const t = tables.get(r.table);
    if (!t || !t.existing) { errors.push(`set_admin_access: table "${String(r.table).slice(0, 60)}" does not exist (new tables take admin_access in create_tables).`); continue; }
    if (r.level !== 'read' && r.level !== 'manage') { errors.push(`set_admin_access.${r.table}: level must be "read" or "manage".`); continue; }
    if (raised.has(r.table)) { errors.push(`set_admin_access: table "${r.table}" is repeated.`); continue; }
    if (adminRank(r.level) <= adminRank(t.admin ?? 'none')) { errors.push(`set_admin_access.${r.table}: it is already "${t.admin ?? 'none'}"; from the chat the level can only go UP. Lowering it is done in Ajustes → Base de datos → Tablas.`); continue; }
    raised.add(r.table);
    statements.push(adminSql(r.table, r.level));
    changed.push({ table: r.table, action: 'admin_access', level: r.level });
  }

  // 3) filas
  let totalRows = 0;
  for (const ins of inserts) {
    if (!ins || typeof ins !== 'object') { errors.push('insert_rows: each item must be an object.'); continue; }
    const t = tables.get(ins.table);
    if (!t) { errors.push(`insert_rows: table "${ins.table}" does not exist.`); continue; }
    if (t.access === 'user') { errors.push(`insert_rows: "${ins.table}" is a "user" table: every row belongs to a signed-in visitor and is created from the site, not from the chat.`); continue; }
    if (!Array.isArray(ins.rows) || ins.rows.length === 0) { errors.push(`insert_rows.${ins.table}: rows must be a non-empty array.`); continue; }
    totalRows += ins.rows.length;
    const byName = new Map(t.cols.map((c) => [c.name, c]));
    const keys = [];
    const rowsSql = [];
    let ok = true;
    for (const [i, row] of ins.rows.entries()) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) { errors.push(`insert_rows.${ins.table}[${i}]: each row must be an object.`); ok = false; continue; }
      if (Buffer.byteLength(JSON.stringify(row), 'utf8') > DB_LIMITS.rowBytes) { errors.push(`insert_rows.${ins.table}[${i}]: a row can weigh at most ${DB_LIMITS.rowBytes / 1024} KB.`); ok = false; continue; }
      for (const k of Object.keys(row)) {
        const col = byName.get(k);
        if (!col || k === 'id' || k === 'created_at' || k === 'user_id') { errors.push(`insert_rows.${ins.table}[${i}]: column "${k}" is unknown or automatic.`); ok = false; continue; }
        if (!keys.includes(k)) keys.push(k);
      }
      for (const c of t.cols) if (c.required && c.name !== 'id' && c.name !== 'created_at' && (row[c.name] === undefined || row[c.name] === null)) { errors.push(`insert_rows.${ins.table}[${i}]: "${c.name}" is required.`); ok = false; }
    }
    if (!ok) continue;
    for (const [i, row] of ins.rows.entries()) {
      const cells = [];
      for (const k of keys) {
        if (row[k] === undefined) { cells.push('default'); continue; }
        const v = valueSql(ins.table, { ...byName.get(k), max_length: byName.get(k).max_length }, row[k]);
        if (v.error) { errors.push(`insert_rows.${ins.table}[${i}]: ${v.error}`); ok = false; } else cells.push(v.sql);
      }
      rowsSql.push(`(${cells.join(', ')})`);
    }
    if (!ok) continue;
    statements.push(`insert into public.${quoteIdent(ins.table)} (${keys.map(quoteIdent).join(', ')}) values\n${rowsSql.join(',\n')};`);
    changed.push({ table: ins.table, action: 'rows_added' });
  }
  if (totalRows > DB_LIMITS.rows) errors.push(`At most ${DB_LIMITS.rows} rows per message.`);

  if (errors.length) return { errors, sql: '', changed: [], accounts: false, roles: false };
  // Los roles van PRIMERO: las reglas de administrador llaman a wyrd_is_admin(), que tiene que existir.
  return { errors: [], sql: [roles ? ROLES_SQL : '', ...statements].filter(Boolean).join('\n'), changed, accounts, roles };
}

/** Texto del sistema (sin caché, después de los archivos). Sin base: solo el aviso. Con base: herramienta, reglas y el esquema actual. Las negativas (cannot) viven en systemPrompt de staticEdit.js. */
export function dbSystemText({ ready, schema, accounts = false, mail = { email: false, confirm: false, published: false }, roles = false }) {
  if (!ready) {
    return `DATABASE: this site has NO database yet, so db_change cannot be used (see "When to use cannot").`;
  }
  const list = schema.length
    ? schema.map((t) => `- ${t.name} [${t.access}${t.admin && t.admin !== 'none' ? `, admins ${t.admin}` : ''}]: ${t.columns.map((c) => `${c.name} ${c.type}${c.required ? ' required' : ''}`).join(', ')}`).join('\n')
    : '(no tables yet)';
  return `DATABASE. This site HAS a database and window.wyrdDb already exists on every page (a Supabase client): do NOT create it, do NOT load another library, do NOT touch wyrd/ or vendor/.
You never write SQL. To create or extend tables, or to load rows, call the db_change tool ONCE with everything in it: one object with any of create_tables, add_columns, insert_rows, accounts. It is validated at once (fix the errors it lists) and runs only when finish is accepted.

- create_tables: [{ "name", "access": "catalog"|"inbox"|"private"|"user"|"members", "columns": [{ "name", "type", "required"?, "max_length"?, "references"? }] }]
- add_columns:   [{ "table", "columns": [...] }]   (existing tables only; added columns cannot be required)
- insert_rows:   [{ "table", "rows": [ {column: value, ...} ] }]   (NOT allowed in "user" tables)
- roles: true   (turns on administrator roles; REQUIRED in the same change whenever any table uses admin_access or the site code uses wyrdAuth.isAdmin; it also needs accounts; harmless if already on)
- set_admin_access: [{ "table", "level": "read"|"manage" }]   (existing tables only, only to RAISE the level; it needs "roles": true in the same change)
- create_tables items also accept "admin_access": "none"|"read"|"manage" (default none)
- accounts: true   (turns on email + password accounts; required in any change that creates a "user" or "members" table or whose site code uses wyrdDb.auth; harmless if already on; it can be the only key)
Types: ${DB_TYPES.join(', ')}. Names: lowercase letters, digits and _, start with a letter, max 40, no SQL reserved words. id (uuid) and created_at are added automatically: never declare or send them.
"references" is a table name (a uuid column pointing to that table's id); the table must already exist or be created in the same change.
Limits per message: ${DB_LIMITS.newTables} new tables, ${DB_LIMITS.rows} rows, ${DB_LIMITS.rowBytes / 1024} KB per row; ${DB_LIMITS.tables} tables and ${DB_LIMITS.columns} columns per table in total. Text columns hold up to ${DB_LIMITS.textDefault} characters unless max_length says otherwise.
DATA THAT LIVES IN TABLES. If the site shows a value from a table (price, name, text, photo), the change goes IN THE TABLE with update_rows, never faked in the HTML. Read first with read_rows { table, limit? } (catalog and private tables only, up to ${ROW_LIMITS.read} rows). update_rows { table, changes: [{ id, set: { column: value } }] } works only on catalog and private tables, at most ${ROW_LIMITS.update} rows per task, never id, created_at or user_id; it is validated at once and runs when finish is accepted, together with db_change and before the files are saved. If the HTML also has a fallback value, leave both equal. In the summary say where the change landed ("lo cambié en la base, se ve sin volver a publicar"). Never say you could not see a table: if it is catalog or private, read it. inbox, user and members tables hold visitors' data: read_rows only gives their columns and row count. Rows cannot be deleted from the chat.
If the site still shows a value as fixed text in the HTML, connect it to the table as usual.

Access modes:
- catalog: ANY visitor can READ it (products, prices, menus, posts). Never put personal data or anything not meant to be public in a catalog.
- inbox: ANY visitor can SEND rows but cannot read them (orders, contact messages, bookings). The owner sees them in Ajustes → Base de datos → Tablas.
- private: nobody from the site; only the owner.
- user: each signed-in visitor sees and changes ONLY their own rows (their orders, their profile). The database adds a user_id column by itself. Nobody without a session sees anything. Needs accounts.
- members: any signed-in visitor can READ it; nobody writes from the site (members-only content). Needs accounts.

${accountsText(accounts, mail)}

${rolesText(roles)}

Current tables of this site:
${list}

How the site code uses it (edit the site files with replace_in_file as usual):
- Read a catalog: const { data, error } = await wyrdDb.from('table').select('*')
- Send to an inbox: const { error } = await wyrdDb.from('table').insert({ ... })   (do NOT chain .select(): an inbox cannot be read)
- Without a session, from the site ONLY read catalog tables and ONLY send to inbox tables. Never upsert or realtime. Auth, update and delete are allowed ONLY as described in ACCOUNTS (and only when accounts are ON).
- Always show three visible states: loading, empty, and error. If the database does not answer, the site must not break: keep working and show a short message.
- In an inbox, validate in the browser before sending and show a confirmation; never try to read back what was sent.
- When moving fixed content from the HTML into a table (for example the products): create it as catalog, load today's rows with insert_rows, and change the site to draw them from the database with the SAME design (same markup, classes and styles).
- Keep any existing fallback so the page still looks right while loading.
The finish summary must say, in the user's language: which tables were created or changed and their mode, which part of the site uses them, and for an inbox end with: "Cualquier visitante puede enviar. Verás lo recibido en Ajustes → Base de datos → Tablas."
If accounts were turned on or used: also say what was turned on, where sign-up and sign-in sit in the site, and end with: "En la vista previa la sesión no se conserva al recargar; en el sitio publicado sí."`;
}

/** Administradores (D4): un solo rol; el dueño los marca en Ajustes. */
function rolesText(on) {
  return `ADMINISTRATORS. Roles are currently ${on ? 'ON' : 'OFF'}. There is ONE role, "admin". The OWNER marks who is an administrator in Ajustes → Base de datos → Usuarios; you can never assign or remove administrators.
Each table has an admin_access: "none" (default), "read" (administrators can READ every row) or "manage" (administrators can read, insert, change and delete every row). It is independent of the table mode: in a "user" table, admins with "manage" can change the rows of any user, while each normal user still sees only their own.
- Ask for the LOWEST level the panel needs ("read" if it only shows data). Use create_tables.admin_access for new tables and set_admin_access for existing ones (raise only; lowering is done by the owner in Ajustes → Base de datos → Tablas). Always add "roles": true (and "accounts": true if accounts are OFF) in the same db_change.
- An admin panel goes in its OWN page or section, shown only when \`await window.wyrdAuth.isAdmin()\` is true (a promise that answers true or false; false without a session or on any failure; call it again after onAuthStateChange). If false: send the visitor to sign in or show "No tienes acceso".
- HIDING IS NOT PROTECTING: what protects the data is each table's admin_access. Never put data in a catalog table "because the panel is hidden".
- In the panel: show loading, empty and error states; ask for confirmation before deleting; never show passwords or tokens. The panel reads and writes with window.wyrdDb (the signed-in admin's session); read_rows and update_rows still work only on catalog and private tables.
- Never create a screen or code to "become an administrator", never write to wyrd_roles, never call wyrd_is_admin yourself in SQL.
- In the summary say which tables are now open to administrators and at which level, where the panel is, and end with: "Marca quién es administrador en Ajustes → Base de datos → Usuarios."`;
}

/** Cuentas de usuario (D3): qué puede hacer el sitio y cómo. Apagadas: el modelo sabe que debe encenderlas con "accounts": true. */
function accountsText(on, mail) {
  return `ACCOUNTS (email + password, and "Continuar con Google"; minimum password 8 characters). ${mail.confirm ? 'Email confirmation is ON: a new account must confirm by email before it can sign in.' : 'No confirmation email: the account is active as soon as the visitor signs up.'} Accounts are currently ${on ? 'ON' : 'OFF'}.
If the user asks for sign-up, login, "my account" or data per customer and accounts are OFF, include "accounts": true in db_change (it can be the only key).
Use window.wyrdDb.auth: signUp({ email, password }), signInWithPassword({ email, password }), signOut(), getSession(), onAuthStateChange(callback).
Site code rules for accounts:
- Sign-up, sign-in and sign-out with the site's own design (a page or a window, whatever the user asks).
- Clear messages in the site's language for: email already registered, password too short (minimum 8), wrong credentials, no connection. NEVER show the raw technical message.
- The interface follows the session with onAuthStateChange (for example "Entrar" <-> "Mi cuenta / Salir").
- A private section is hidden without a session and sends the visitor to sign in; but the REAL protection is the table mode: never put private data in a catalog table "because the page is hidden".
- In a "user" table do NOT send user_id: the database sets it. A normal select returns only the signed-in visitor's own rows.
- Never store passwords or tokens in tables, in the HTML or in global variables.
- A signed-in visitor may select, insert, update and delete ONLY in "user" tables (their own rows) and select in "members" tables. No other writes (the only exception: a signed-in ADMINISTRATOR in tables whose admin_access allows it; see ADMINISTRATORS).
${mail.email ? `
PASSWORD RECOVERY (account email is ACTIVE; when the user asks for "forgot my password" / recover password, build it with the site's design):
- "Olvidé mi contraseña": ask for the email and call window.wyrdDb.auth.resetPasswordForEmail(email, { redirectTo: <absolute address of a page of this site, built with window.location.origin + that page's path> }). ALWAYS show the SAME message, whether the email has an account or not and even if the call returns an error: "Si ese correo tiene cuenta, te llegará un enlace" (in the site's language). Never reveal whether an email exists.
- When the visitor comes back from the email link, onAuthStateChange fires the event "PASSWORD_RECOVERY" on that page: show a screen to type the new password twice (minimum 8, both must match, clear messages) and call window.wyrdDb.auth.updateUser({ password }); then say it worked and go to the signed-in state. The redirect page must register this onAuthStateChange listener on load.
${mail.published ? '' : '- This site is NOT published yet: the finish summary must also say, in the language of the user: "Recuperar contraseña funcionará cuando publiques el sitio."'}
${mail.confirm ? '- Email confirmation is ON: after signUp, do NOT treat the visitor as signed in; show "Revisa tu correo para activar tu cuenta" (in the language of the site). Signing in before confirming fails: show a clear message.' : ''}` : ''}
GOOGLE SIGN-IN (works only on the PUBLISHED site; in the preview it rejects): when the user asks for "entrar con Google" / Google sign-in, add a button with the site's own style and the text "Continuar con Google" (a simple inline SVG or just text; never an external image of the Google logo). On click call window.wyrdAuth.google() directly from the click handler (never after an await). On the published site it takes the visitor to Google and back to THE SAME PAGE (the call never resolves; the page reloads), and when they are back the session is created by itself: the page must register onAuthStateChange on load (SIGNED_IN) and show the signed-in state. If it fails on the way back, the event "wyrd:google-error" fires on window: listen for it and show a clear message in the site's language. wyrdAuth.google() may redirect the WHOLE page: never leave loading states that depend on the promise finishing on the same page. In the preview the call rejects: show its message ("Entrar con Google funciona en el sitio publicado"). Needs accounts ON (include "accounts": true in db_change if OFF). Never configure Google inside the site's database.`;
}

// ---------------------------------------------------------------------------
// B8c (2026-11-26): arreglos de seguridad FIJOS desde el chat. El modelo no escribe SQL: elige un arreglo de un hallazgo que
// Ajustes → Seguridad marca AHORA (lo ignorado con nota no llega aquí) y esto arma el SQL. Corre con los demás cambios de base.
// ---------------------------------------------------------------------------
export const SECURITY_POLICY_KINDS = Object.freeze(['public_pii_read', 'public_write', 'auth_write', 'auth_pii_read', 'public_insert_privileged']);
// Permisos abiertos de Wyrd: al quitarlos la tabla queda privada, y su comentario tiene que decirlo (si no, el barrido de RLS
// vuelve a crear wyrd_public_read por la marca wyrd:read=public).
const WYRD_OPEN_POLICIES = new Set(['wyrd_public_read', 'wyrd_public_insert', 'wyrd_members_read']);

/**
 * @param {{ fixes?: { action: string, table: string, policy?: string }[] }} input
 * @param {{ kind: string, table?: string, policy?: string }[]} findings hallazgos ACTIVOS de Seguridad (sin los ignorados)
 * @returns {{ errors: string[], sql: string, done: { table: string, action: 'permission_removed' | 'protection_on', policy?: string }[] }}
 */
export function planSecurityFixes(input, findings) {
  const fixes = Array.isArray(input?.fixes) ? input.fixes : null;
  if (!fixes || fixes.length === 0) return { errors: ['security_fix needs "fixes": a non-empty array.'], sql: '', done: [] };
  if (fixes.length > 10) return { errors: ['At most 10 fixes per task.'], sql: '', done: [] };
  const errors = [];
  const statements = [];
  const done = [];
  const seen = new Set();
  const toPrivate = new Set();
  for (const f of fixes) {
    const table = typeof f?.table === 'string' ? f.table : '';
    const policy = typeof f?.policy === 'string' ? f.policy : '';
    if (f?.action === 'remove_permission') {
      if (!findings.some((x) => SECURITY_POLICY_KINDS.includes(x.kind) && x.table === table && x.policy === policy)) {
        errors.push(`remove_permission "${policy}" on "${table}": Seguridad does not flag that permission now (only current findings that are not ignored can be fixed).`);
        continue;
      }
      if (seen.has(`p|${table}|${policy}`)) continue;
      seen.add(`p|${table}|${policy}`);
      statements.push(`drop policy if exists ${quoteIdent(policy)} on public.${quoteIdent(table)};`);
      if (WYRD_OPEN_POLICIES.has(policy)) toPrivate.add(table);
      done.push({ table, action: 'permission_removed', policy });
    } else if (f?.action === 'enable_protection') {
      if (!findings.some((x) => x.kind === 'rls_off' && x.table === table)) {
        errors.push(`enable_protection on "${table}": Seguridad does not flag that table as unprotected now.`);
        continue;
      }
      if (seen.has(`r|${table}`)) continue;
      seen.add(`r|${table}`);
      statements.push(`alter table public.${quoteIdent(table)} enable row level security;`);
      done.push({ table, action: 'protection_on' });
    } else {
      errors.push('Each fix needs "action": "remove_permission" (with table and policy) or "enable_protection" (with table).');
    }
  }
  for (const t of toPrivate) {
    const q = `public.${quoteIdent(t)}`;
    statements.push(`do $wyrd_c$ begin execute format('comment on table %s is %L', ${lit(q)}, trim('wyrd:access=private ' || regexp_replace(coalesce(obj_description(${lit(q)}::regclass, 'pg_class'), ''), '\\s*(wyrd:access=\\w+|wyrd:read=public)', '', 'g'))); end $wyrd_c$;`);
  }
  return errors.length ? { errors, sql: '', done: [] } : { errors, sql: statements.join('\n'), done };
}
