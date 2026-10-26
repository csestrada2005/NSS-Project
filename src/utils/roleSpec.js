/**
 * roleSpec — roles genéricos (2026-10-21, parte A, fase 1: vocabulario y plantillas; el flujo con la IA es la fase 2).
 *
 * Cada rol es una ESPECIFICACIÓN:
 *   { rol: 'recepcion', nombre: 'Recepción', areas: ['/recepcion'],
 *     tablas: { reservas: ['leer_todas', 'escribir_todas'], clientes: ['leer_todas'], pagos: [] } }
 * Niveles por tabla (sólo LECTURA): leer_propias, leer_todas. Lista vacía = sin acceso. `admin` tiene todo, siempre, y no se
 * puede modificar ni quitar; `cliente` es una especificación más (leer_propias sobre sus tablas).
 *
 * Fase 2 (2026-10-26): un rol que no es admin NUNCA escribe por política (RLS no limita columnas: con "editar" podría cambiar
 * el precio). Escribe por ACCIONES cerradas, declaradas al crear el rol en `acciones: { tabla: [{ tipo, … }] }`:
 *   crear { columnas } · editar_campos { columnas } · cambiar_estado { columna, valores } · borrar.
 * Cada acción es una función security definer `wyrd_<rol>_<tabla>_<tipo>` que comprueba el rol, las columnas y (si el rol
 * sólo lee lo suyo) la propiedad de la fila. El alcance de una acción es el de la lectura de esa tabla. Nada depende del
 * nombre del rol: sólo la especificación. Comodín `"*"` (tablas y acciones): todas las tablas del proyecto menos las vedadas;
 * `columnas: '*'` = todas las que se pueden tocar. Se expande a una lista explícita ANTES de validar y de generar.
 *
 * Una plantilla fija de política por nivel, con nombre fijo `wyrd_<rol>_<tabla>_<nivel>`. Las _propias usan la cadena
 * hacia auth.users (directa: columna que referencia auth.users; o vía cliente_id → clientes.user_id). Si una tabla no
 * tiene esa cadena NO se inventa la columna: se pregunta al dueño. Nada de DROP (pediría la frase de borrado): al cambiar
 * un permiso se hace `alter policy` si ya existe y `create policy` si no (bloque idempotente).
 *
 * Todo va en migraciones `<sello>_wyrd_roles_*.sql`, que la IA no puede escribir.
 */

import { writesInCode } from './columnContract.js';

export const LEVELS = Object.freeze(['leer_propias', 'leer_todas']);
export const ACTIONS = Object.freeze(['crear', 'editar_campos', 'cambiar_estado', 'borrar']);
export const BASE_ROLES = Object.freeze(['admin', 'cliente']);

const ROLE_ID = /^[a-z][a-z0-9_]{1,30}$/;
const TABLE_ID = /^[a-z_][a-z0-9_]{0,62}$/;
const AREA = /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_AREAS = new Set(['/login', '/reset-password', '/admin', '/cliente']);
/** Tablas que ningún rol puede tocar con permisos: las del propio sistema de roles y el esquema auth. */
const FORBIDDEN_TABLES = new Set(['roles', 'user_roles']);

/**
 * La cadena de una tabla hacia auth.users, leída del esquema (tableSchemas). Sin IA.
 * @returns {{ kind: 'direct', column: string } | { kind: 'chain', column: string, table: string, ownerColumn: string } | null}
 */
export function ownerChain(table, schemas) {
  const cols = schemas?.get(table)?.cols;
  if (!cols) return null;
  for (const [column, info] of cols) if (info.refAuthUsers) return { kind: 'direct', column };
  for (const [column, info] of cols) {
    if (!info.refTable) continue;
    const ownerColumn = [...(schemas.get(info.refTable)?.cols ?? [])].find(([, i]) => i.refAuthUsers)?.[0];
    if (ownerColumn) return { kind: 'chain', column, table: info.refTable, ownerColumn };
  }
  return null;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const BOOKKEEPING = /^(created_at|updated_at|creado_en|actualizado_en|inserted_at|fecha_creacion)$/;
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const SQL_TYPE = /^[a-z][a-z0-9_.]*$/;

/** La llave primaria de una tabla (la columna marcada, o `id`). */
export function pkOf(table, schemas) {
  const cols = schemas?.get(table)?.cols;
  if (!cols) return null;
  for (const [column, info] of cols) if (info.isPk) return { column, type: info.type };
  return cols.has('id') ? { column: 'id', type: cols.get('id').type } : null;
}

/** Alcance de las acciones de una tabla = el de su lectura: 'todas' si lee todas las filas, 'propias' si sólo las suyas. */
const scopeOf = (levels) => (levels.includes('leer_todas') ? 'todas' : levels.includes('leer_propias') ? 'propias' : null);

/** Columnas que ninguna acción toca: la llave, las que apuntan a auth.users y, en alcance propio, la que lleva al dueño. */
function protectedColumns(table, schemas, scope) {
  const out = new Set();
  const pk = pkOf(table, schemas);
  if (pk) out.add(pk.column);
  for (const [column, info] of schemas?.get(table)?.cols ?? []) if (info.refAuthUsers) out.add(column);
  const chain = scope === 'propias' ? ownerChain(table, schemas) : null;
  if (chain) out.add(chain.column);
  return out;
}

/**
 * Expande el comodín `"*"` y `columnas: '*'` a listas explícitas (lo explícito de una tabla gana sobre el comodín).
 * Sin esquema o con una especificación rara se devuelve tal cual (la validación la rechaza).
 */
export function resolveSpec(spec, schemas) {
  if (!isObj(spec) || !schemas || !isObj(spec.tablas)) return spec;
  const wildLevels = Array.isArray(spec.tablas['*']) ? spec.tablas['*'] : null;
  const acciones = isObj(spec.acciones) ? spec.acciones : {};
  const wildActs = Array.isArray(acciones['*']) ? acciones['*'].filter((a) => a?.tipo !== 'cambiar_estado') : [];
  const tablas = {};
  const accs = {};
  if (wildLevels) {
    for (const table of schemas.keys()) {
      if (FORBIDDEN_TABLES.has(table)) continue;
      const levels = wildLevels.filter((l) => !String(l).endsWith('_propias') || ownerChain(table, schemas));
      if (levels.length > 0) tablas[table] = levels;
    }
  }
  const explicitTables = Object.fromEntries(Object.entries(spec.tablas).filter(([t]) => t !== '*'));
  Object.assign(tablas, explicitTables);
  for (const table of Object.keys(tablas)) {
    if (Object.prototype.hasOwnProperty.call(acciones, table)) continue;
    const scope = Array.isArray(tablas[table]) ? scopeOf(tablas[table]) : null;
    if (!scope || wildActs.length === 0 || !schemas.has(table)) continue;
    const chain = scope === 'propias' ? ownerChain(table, schemas) : null;
    const fits = wildActs.filter((a) => (a?.tipo === 'crear' ? !(chain && chain.kind !== 'direct') : a?.tipo === 'editar_campos' || a?.tipo === 'borrar' ? pkOf(table, schemas) : true));
    if (fits.length > 0) accs[table] = fits;
  }
  for (const [table, list] of Object.entries(acciones)) if (table !== '*') accs[table] = list;
  for (const [table, list] of Object.entries(accs)) {
    if (!Array.isArray(list)) continue;
    const skip = protectedColumns(table, schemas, Array.isArray(tablas[table]) ? scopeOf(tablas[table]) : null);
    accs[table] = list.map((a) => {
      if (!isObj(a) || (a.tipo !== 'crear' && a.tipo !== 'editar_campos') || !schemas.has(table)) return a;
      const cols = schemas.get(table).cols;
      // Bookkeeping de la base (llave con default, created_at…): no es algo que una persona escriba. Se quita sin más;
      // lo que lleva al usuario (auth.users) NO se quita aquí: sigue siendo un rechazo del validador.
      const soft = (c) => BOOKKEEPING.test(c) || Boolean(cols.get(c)?.isPk && (a.tipo === 'editar_campos' || cols.get(c).hasDefault));
      if (a.columnas === '*') {
        return { ...a, columnas: [...cols.keys()].filter((c) => !soft(c) && (a.tipo === 'crear' ? !cols.get(c).refAuthUsers : !skip.has(c))) };
      }
      return Array.isArray(a.columnas) ? { ...a, columnas: a.columnas.filter((c) => !soft(c)) } : a;
    });
  }
  return { ...spec, tablas, ...(Object.keys(accs).length > 0 || spec.acciones !== undefined ? { acciones: accs } : {}) };
}

/**
 * Valida una especificación SIN IA.
 * @param {any} spec
 * @param {{ schemas?: Map<string, any> }} [opts] esquema del proyecto (publicFormGuard.tableSchemas)
 * @returns {{ ok: boolean, errors: { code: string, detail?: string }[], ask: { table: string, level: string }[] }}
 *   ask: permisos _propias en tablas sin cadena hacia auth.users (se pregunta al dueño, no se inventa la columna)
 */
export function validateRoleSpec(rawSpec, { schemas = null } = {}) {
  const errors = [];
  const ask = [];
  const fail = (code, detail) => errors.push({ code, ...(detail ? { detail } : {}) });
  if (!rawSpec || typeof rawSpec !== 'object') return { ok: false, errors: [{ code: 'bad_spec' }], ask };
  if (isObj(rawSpec.acciones) && Array.isArray(rawSpec.acciones['*']) && rawSpec.acciones['*'].some((a) => a?.tipo === 'cambiar_estado')) fail('wildcard_action', 'cambiar_estado');
  const spec = resolveSpec(rawSpec, schemas);
  if (!ROLE_ID.test(String(spec.rol ?? ''))) fail('bad_role_id', String(spec.rol));
  else if (spec.rol === 'admin') fail('admin_is_fixed');
  if (typeof spec.nombre !== 'string' || spec.nombre.trim() === '' || spec.nombre.length > 60) fail('bad_name');
  for (const a of Array.isArray(spec.areas) ? spec.areas : []) {
    if (!AREA.test(String(a)) || RESERVED_AREAS.has(a)) fail('bad_area', String(a));
  }
  if (spec.areas !== undefined && !Array.isArray(spec.areas)) fail('bad_area', 'areas');
  const tablas = spec.tablas && typeof spec.tablas === 'object' && !Array.isArray(spec.tablas) ? spec.tablas : null;
  if (!tablas) fail('bad_tables');
  for (const [table, levels] of Object.entries(tablas ?? {})) {
    if (!TABLE_ID.test(table) || table.includes('.') || FORBIDDEN_TABLES.has(table)) { fail('forbidden_table', table); continue; }
    if (!Array.isArray(levels) || levels.some((l) => !LEVELS.includes(l))) { fail('bad_level', table); continue; }
    if (schemas && !schemas.has(table)) { fail('unknown_table', table); continue; }
    if (schemas) {
      const own = levels.filter((l) => l.endsWith('_propias'));
      if (own.length > 0 && !ownerChain(table, schemas)) for (const level of own) ask.push({ table, level });
    }
  }
  validateActions(spec, schemas, fail);
  return { ok: errors.length === 0, errors, ask };
}

function validateActions(spec, schemas, fail) {
  if (spec.acciones === undefined) return;
  if (!isObj(spec.acciones)) { fail('bad_actions'); return; }
  const tablas = isObj(spec.tablas) ? spec.tablas : {};
  for (const [table, list] of Object.entries(spec.acciones)) {
    if (!IDENT.test(table) || FORBIDDEN_TABLES.has(table)) { fail('forbidden_table', table); continue; }
    const scope = Array.isArray(tablas[table]) ? scopeOf(tablas[table]) : null;
    if (!scope) { fail('action_needs_read', table); continue; }
    if (!Array.isArray(list) || list.length === 0) { fail('bad_actions', table); continue; }
    if (!schemas) continue;
    if (!schemas.has(table)) { fail('unknown_table', table); continue; }
    const chain = ownerChain(table, schemas);
    if (scope === 'propias' && !chain) continue; // la lectura ya pregunta (ask); sin dueño no hay acción propia
    const cols = schemas.get(table).cols;
    const blocked = protectedColumns(table, schemas, scope);
    const pk = pkOf(table, schemas);
    const seen = new Set();
    for (const a of list) {
      const tipo = isObj(a) ? a.tipo : undefined;
      if (!ACTIONS.includes(tipo)) { fail('bad_action', `${table}: ${String(tipo)}`); continue; }
      if (seen.has(tipo)) { fail('dup_action', `${table}: ${tipo}`); continue; }
      seen.add(tipo);
      if (`wyrd_${spec.rol}_${table}_${tipo}`.length > 63) fail('name_too_long', `${table}: ${tipo}`);
      if (tipo !== 'crear' && (!pk || !SQL_TYPE.test(pk.type))) { fail('no_pk', table); continue; }
      const checkColumns = (names, allowPk) => {
        if (!Array.isArray(names) || names.length === 0) { fail('bad_columns', `${table}: ${tipo}`); return; }
        for (const c of names) {
          if (typeof c !== 'string' || !cols.has(c)) fail('bad_column', `${table}.${String(c)}`);
          else if (tipo === 'crear' ? cols.get(c).refAuthUsers : blocked.has(c) && !(allowPk && c === pk?.column)) fail('protected_column', `${table}.${c}`);
        }
      };
      if (tipo === 'crear') {
        checkColumns(a.columnas, false);
        if (scope === 'propias' && chain.kind !== 'direct') fail('action_scope', `${table}: crear`);
      } else if (tipo === 'editar_campos') checkColumns(a.columnas, false);
      else if (tipo === 'cambiar_estado') {
        const info = typeof a.columna === 'string' ? cols.get(a.columna) : null;
        if (!info) fail('bad_column', `${table}.${String(a.columna)}`);
        else {
          if (blocked.has(a.columna)) fail('protected_column', `${table}.${a.columna}`);
          if (!SQL_TYPE.test(info.type)) fail('unsupported_type', `${table}.${a.columna}`);
          if (!Array.isArray(a.valores) || a.valores.length === 0 || a.valores.some((v) => typeof v !== 'string' || v === '' || v.length > 60)) fail('bad_status_value', table);
          else for (const v of a.valores) if (info.values && !info.values.includes(v)) fail('bad_status_value', `${table}.${a.columna}: ${v}`);
        }
      }
    }
  }
}

const q = (s) => `"${s}"`;
const ownCondition = (chain) => (chain.kind === 'direct'
  ? `${chain.column} = auth.uid()`
  : `${chain.column} in (select id from public.${chain.table} where ${chain.ownerColumn} = auth.uid())`);

/** Nombre fijo de una política: wyrd_<rol>_<tabla>_<nivel> (escribir lleva además _crear o _editar). */
export const policyName = (rol, table, level, part = '') => `wyrd_${rol}_${table}_${level}${part ? `_${part}` : ''}`;

/** Un bloque idempotente: alter policy si existe, create policy si no (sin DROP). */
function upsertPolicy({ name, table, command, using, check }) {
  const alter = [using ? `using (${using})` : '', check ? `with check (${check})` : ''].filter(Boolean).join(' ');
  const create = `create policy ${q(name)} on public.${table} for ${command} to authenticated ${alter};`;
  return `do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = '${table}' and policyname = '${name}') then
    alter policy ${q(name)} on public.${table} ${alter};
  else
    ${create}
  end if;
end $$;`;
}

/**
 * Las políticas de una especificación, una plantilla fija por nivel.
 * @returns {{ name: string, table: string, level: string, sql: string }[]}  [] si la especificación no es válida
 */
export function policiesFor(rawSpec, schemas) {
  if (!validateRoleSpec(rawSpec, { schemas }).ok) return [];
  const spec = resolveSpec(rawSpec, schemas);
  const rol = spec.rol;
  const out = [];
  const bridges = new Set(); // tablas puente de la cadena (clientes): el rol también debe poder leer SU propia ficha
  for (const [table, levels] of Object.entries(spec.tablas)) {
    const chain = ownerChain(table, schemas);
    for (const level of levels) {
      const own = level.endsWith('_propias');
      if (own && !chain) continue; // se pregunta al dueño (validateRoleSpec.ask); nunca se inventa la columna
      if (own && chain.kind === 'chain') bridges.add(JSON.stringify([chain.table, chain.ownerColumn]));
      const rule = own ? `public.has_role(auth.uid(), '${rol}') and ${ownCondition(chain)}` : `public.has_role(auth.uid(), '${rol}')`;
      const name = policyName(rol, table, level);
      out.push({ name, table, level, sql: upsertPolicy({ name, table, command: 'select', using: rule, check: null }) });
    }
  }
  // La subconsulta de la cadena (select id from clientes where user_id = auth.uid()) también pasa por RLS: sin una política
  // que deje al rol leer su propia ficha, la subconsulta sale vacía y el rol no vería nada (lo encontró una prueba en Postgres).
  for (const key of bridges) {
    const [table, ownerColumn] = JSON.parse(key);
    if (Object.prototype.hasOwnProperty.call(spec.tablas, table) && spec.tablas[table].some((l) => l.startsWith('leer'))) continue;
    const name = policyName(rol, table, 'leer_propias');
    if (out.some((x) => x.name === name)) continue;
    out.push({ name, table, level: 'leer_propias', sql: upsertPolicy({ name, table, command: 'select', using: `public.has_role(auth.uid(), '${rol}') and ${ownerColumn} = auth.uid()` }) });
  }
  return out;
}

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * Las funciones de las acciones de una especificación (security definer, search_path fijo, sólo `authenticated`).
 * Idempotentes (`create or replace`). [] si la especificación no es válida.
 * @returns {{ name: string, table: string, tipo: string, sql: string }[]}
 */
export function actionsFor(rawSpec, schemas) {
  if (!validateRoleSpec(rawSpec, { schemas }).ok) return [];
  const spec = resolveSpec(rawSpec, schemas);
  const rol = spec.rol;
  const out = [];
  for (const [table, list] of Object.entries(spec.acciones ?? {})) {
    const scope = scopeOf(spec.tablas[table]);
    const chain = ownerChain(table, schemas);
    if (scope === 'propias' && !chain) continue;
    const pk = pkOf(table, schemas);
    const own = scope === 'propias'
      ? ` and ${chain.kind === 'direct' ? `x.${chain.column} = auth.uid()` : `x.${chain.column} in (select id from public.${chain.table} where ${chain.ownerColumn} = auth.uid())`}`
      : '';
    for (const a of list) {
      const name = `wyrd_${rol}_${table}_${a.tipo}`;
      const args = a.tipo === 'crear' ? 'p_datos jsonb' : a.tipo === 'editar_campos' ? `p_id ${pk.type}, p_datos jsonb` : a.tipo === 'cambiar_estado' ? `p_id ${pk.type}, p_estado text` : `p_id ${pk.type}`;
      const sig = args.split(',').map((p) => p.trim().split(/\s+/).slice(1).join(' ')).join(', ');
      const gate = `if not public.has_role(auth.uid(), ${lit(rol)}) then raise exception 'sin permiso' using errcode = '42501'; end if;`;
      const found = `if not found then raise exception 'no encontrado o sin permiso' using errcode = '42501'; end if;`;
      let body;
      if (a.tipo === 'crear') {
        const keys = `array[${a.columnas.map(lit).join(', ')}]`;
        const ownCol = scope === 'propias' ? chain.column : null;
        body = `declare v_cols text;
begin
  ${gate}
  if exists (select 1 from jsonb_object_keys(p_datos) k where k <> all (${keys})) then raise exception 'columna no permitida' using errcode = '22023'; end if;
  select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(p_datos) k;
  if v_cols is null then raise exception 'sin datos' using errcode = '22023'; end if;
  execute format('insert into public.${table} (%s${ownCol ? `, ${ownCol}` : ''}) select %s${ownCol ? ', auth.uid()' : ''} from jsonb_populate_record(null::public.${table}, $1) as n', v_cols, v_cols) using p_datos;
end;`;
      } else if (a.tipo === 'editar_campos') {
        const sets = a.columnas.map((c) => `${c} = case when p_datos ? ${lit(c)} then n.${c} else x.${c} end`).join(', ');
        body = `begin
  ${gate}
  update public.${table} as x set ${sets} from jsonb_populate_record(null::public.${table}, p_datos) as n where x.${pk.column} = p_id${own};
  ${found}
end;`;
      } else if (a.tipo === 'cambiar_estado') {
        body = `begin
  ${gate}
  if p_estado is null or p_estado <> all (array[${a.valores.map(lit).join(', ')}]) then raise exception 'valor no permitido' using errcode = '22023'; end if;
  update public.${table} as x set ${a.columna} = p_estado::${typeOf(schemas, table, a.columna)} where x.${pk.column} = p_id${own};
  ${found}
end;`;
      } else {
        body = `begin
  ${gate}
  delete from public.${table} as x where x.${pk.column} = p_id${own};
  ${found}
end;`;
      }
      out.push({
        name, table, tipo: a.tipo,
        sql: `create or replace function public.${name}(${args}) returns void language plpgsql security definer set search_path = public as $fn$\n${body}\n$fn$;\n`
          + `revoke all on function public.${name}(${sig}) from public, anon;\n`
          + `grant execute on function public.${name}(${sig}) to authenticated;`,
      });
    }
  }
  return out;
}
const typeOf = (schemas, table, column) => schemas.get(table).cols.get(column).type;

/** El registro del rol (la tabla roles); `admin` y `cliente` ya los crea el módulo. */
export function roleRowSql(spec) {
  const esc = (s) => String(s).replace(/'/g, "''");
  return `insert into public.roles (id, nombre) values ('${esc(spec.rol)}', '${esc(spec.nombre)}')\n  on conflict (id) do update set nombre = excluded.nombre;`;
}

/** ¿El mensaje pide un rol nuevo (que no sea admin ni cliente)? Mientras no exista la fase 2 se contesta con un aviso. */
export function isNewRoleRequest(text) {
  const t = String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const es = /\b(?:crea|crear|creame|agrega|agregar|anade|anadir|nuevo|necesito|quiero|agregame|anademe)\s+(?:un\s+|el\s+)?(?:nuevo\s+)?rol\b(?:\s+(?:de|llamado|que se llame)\s+)?\s*["'“]?([a-z0-9_ ]{2,30})?/.exec(t);
  const en = /\b(?:create|add|new|need|want)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+)?role\b(?:\s+(?:called|named|for)\s+)?\s*["']?([a-z0-9_ ]{2,30})?/.exec(t);
  const m = es ?? en;
  if (!m) return false;
  const name = (m[1] ?? '').trim();
  return !/^(?:admin|administrador|administradora|administrator|cliente|clienta|clientes|customer|client)\b/.test(name);
}

/** Sentencias de un SQL (corta en `;` fuera de comillas y de $tag$…$tag$). */
export function splitSqlStatements(sql) {
  const out = [];
  const text = String(sql ?? '');
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" ) { i = text.indexOf("'", i + 1); i = i === -1 ? text.length : i + 1; continue; }
    if (ch === '-' && text[i + 1] === '-') { const e = text.indexOf('\n', i); i = e === -1 ? text.length : e + 1; continue; }
    if (ch === '$') {
      const tag = /^\$[A-Za-z_]*\$/.exec(text.slice(i));
      if (tag) { const e = text.indexOf(tag[0], i + tag[0].length); i = e === -1 ? text.length : e + tag[0].length; continue; }
    }
    if (ch === ';') { out.push(text.slice(start, i + 1)); start = i + 1; }
    i += 1;
  }
  if (text.slice(start).trim() !== '') out.push(text.slice(start));
  return out;
}

const ROLE_TABLE_WRITE = /^\s*(?:(?:--[^\n]*\n\s*)*)(?:insert\s+into|update|delete\s+from|truncate(?:\s+table)?|alter\s+table(?:\s+if\s+exists)?|drop\s+table(?:\s+if\s+exists)?|create\s+table(?:\s+if\s+not\s+exists)?|grant\s+[\s\S]*?\bon(?:\s+table)?|revoke\s+[\s\S]*?\bon(?:\s+table)?)\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?(?:roles|user_roles)"?\b/i;
const ROLE_TABLE_POLICY = /^\s*(?:(?:--[^\n]*\n\s*)*)(?:create|alter|drop)\s+policy\s+(?:"[^"]*"|\w+)\s+on\s+(?:"?public"?\s*\.\s*)?"?(?:roles|user_roles)"?\b/i;

/**
 * Una migración de la IA sin lo que escribe en roles / user_roles (insert, update, delete, DDL, permisos, políticas):
 * eso lo escribe sólo Wyrd. Un bloque `do $$ … $$` que las toque también se quita.
 * @returns {{ sql: string, removed: string[] }}
 */
export function stripRoleTableWrites(sql) {
  const removed = [];
  const kept = splitSqlStatements(sql).filter((stmt) => {
    const touches = ROLE_TABLE_WRITE.test(stmt) || ROLE_TABLE_POLICY.test(stmt)
      || (/^\s*do\s+\$/i.test(stmt) && /\b(?:insert\s+into|update|delete\s+from|alter\s+table|create\s+policy)\s+(?:"?public"?\s*\.\s*)?"?(?:roles|user_roles)"?\b/i.test(stmt));
    if (touches) removed.push(stmt.trim().split('\n')[0].slice(0, 80));
    return !touches;
  });
  return { sql: removed.length > 0 ? kept.join('').replace(/\n{3,}/g, '\n\n') : sql, removed };
}

/** Roles que existen según las migraciones: admin y cliente, los que se insertan en roles y las etiquetas del enum de antes. */
export function knownRoles(sqlTexts) {
  const roles = new Set(BASE_ROLES);
  for (const raw of sqlTexts ?? []) {
    const sql = String(raw ?? '').replace(/--[^\n]*/g, '');
    for (const m of sql.matchAll(/insert\s+into\s+(?:"?public"?\s*\.\s*)?"?roles"?\s*\([^)]*\)\s*values\s*([\s\S]*?)(?:on\s+conflict|;|$)/gi)) {
      for (const v of m[1].matchAll(/\(\s*'([^']+)'/g)) roles.add(v[1]);
    }
    for (const m of sql.matchAll(/create\s+type\s+(?:"?public"?\s*\.\s*)?"?app_role"?\s+as\s+enum\s*\(([^)]*)\)/gi)) {
      for (const v of m[1].matchAll(/'([^']+)'/g)) roles.add(v[1]);
    }
    for (const m of sql.matchAll(/alter\s+type\s+(?:"?public"?\s*\.\s*)?"?app_role"?\s+add\s+value\s+(?:if\s+not\s+exists\s+)?'([^']+)'/gi)) roles.add(m[1]);
  }
  return roles;
}

// ---------------------------------------------------------------------------
// El rol `cliente` se deriva solo (2026-10-21). Wyrd, no la IA, escribe las políticas de filas propias del panel de cliente:
// toda tabla que leen las páginas de src/pages/cliente/ entra con `leer_propias`, siempre que tenga la cadena hacia
// auth.users (si no la tiene, se PREGUNTA al dueño; no se inventa la columna). La IA sólo escribe las páginas y las tablas.
//
// Lo que NO se deriva: `escribir_propias` / `borrar_propias` aunque la página escriba. La regla vigente es que una clienta nunca
// recibe UPDATE ni DELETE por política (RLS no limita columnas: podría cambiarse el `estado` o el precio de su propia fila); sus
// acciones son funciones security definer. Las escrituras de la página se REPORTAN para que se conviertan en funciones.
// ---------------------------------------------------------------------------

const CLIENT_PAGE = /^src\/(?:pages|components)\/cliente\/.+\.[jt]sx?$/;
const CLIENT_FORMS_FILE = 'src/modules/client-panel/forms.ts';
const FROM_LITERAL = /\.from\(\s*['"`](?:public\.)?([A-Za-z_]\w*)['"`]\s*\)/g;

/**
 * @param {Iterable<[string, string]>} files todo el proyecto
 * @param {Map<string, any>} schemas tableSchemas de las migraciones
 * @returns {{ spec: any, ask: string[], writes: string[] } | null} null si ninguna página del panel de cliente lee una tabla
 */
export function deriveClientSpec(files, schemas) {
  const tables = new Set();
  const writes = new Set();
  for (const [path, content] of files ?? []) {
    // El panel de cliente automático (clientPanel.js) lee por un módulo, no con .from() en la página: sus tablas están en forms.ts.
    if (path === CLIENT_FORMS_FILE && typeof content === 'string') for (const m of content.matchAll(/"table":\s*"([a-z_][a-z0-9_]*)"/g)) tables.add(m[1]);
    if (!CLIENT_PAGE.test(path) || /\.test\./.test(path) || typeof content !== 'string') continue;
    for (const m of content.matchAll(FROM_LITERAL)) tables.add(m[1].toLowerCase());
    for (const w of writesInCode(content)) if (w.op !== 'select') writes.add(w.table);
  }
  const tablas = {};
  const ask = [];
  for (const table of [...tables].sort()) {
    if (FORBIDDEN_TABLES.has(table) || !schemas?.has(table)) continue;
    if (ownerChain(table, schemas)) tablas[table] = ['leer_propias']; else ask.push(table);
  }
  if (Object.keys(tablas).length === 0 && ask.length === 0) return null;
  return {
    spec: { rol: 'cliente', nombre: 'Cliente', tablas },
    ask,
    writes: [...writes].filter((t) => schemas?.has(t)).sort(),
  };
}

const WYRD_ROLES_FILE = /(?:^|\/)\d{14}_wyrd_roles_[a-z0-9_]+\.sql$/;
export const isWyrdRolesMigration = (path) => WYRD_ROLES_FILE.test(String(path ?? ''));

/** Nombres de política wyrd_<rol>_… que ya están en las migraciones de roles del proyecto. */
export function existingWyrdPolicies(files) {
  const names = new Set();
  for (const [path, sql] of files ?? []) {
    if (!isWyrdRolesMigration(path) || typeof sql !== 'string') continue;
    for (const m of sql.matchAll(/\bpolicyname\s*=\s*'(wyrd_[a-z0-9_]+)'/g)) names.add(m[1]);
  }
  return names;
}

/**
 * Sello de 14 dígitos para una migración de Wyrd que usa tablas de la IA. Va DESPUÉS de todo, también de lo que el renombrado
 * de migraciones de la IA va a asignar (ahora + unos segundos por archivo): las de Wyrd no se renombran, y con el sello de antes
 * quedó ANTES de las tablas que usa (Pilates Brisa).
 */
export function wyrdStampAfter(files, now = Date.now()) {
  const stamps = [...(files ?? [])].map(([p]) => /(?:^|\/)migrations\/(\d{14})_/.exec(p)?.[1]).filter(Boolean).map(BigInt);
  const soon = BigInt(new Date(now + 10 * 60 * 1000).toISOString().replace(/\D/g, '').slice(0, 14));
  const latest = stamps.length ? stamps.reduce((a, b) => (a > b ? a : b)) : 20000101000000n;
  return String((latest > soon ? latest : soon) + 1n);
}

/**
 * La migración `<sello>_wyrd_roles_cliente.sql` con las políticas que todavía no existen (nada si ya están todas).
 * El sello es posterior a TODAS las migraciones del proyecto: las tablas ya existen cuando corre.
 * @returns {{ path: string, sql: string, policies: string[] } | null}
 */
export function clientRoleMigration(files, schemas, now = Date.now()) {
  const derived = deriveClientSpec(files, schemas);
  if (!derived || Object.keys(derived.spec.tablas).length === 0) return null;
  const have = existingWyrdPolicies(files);
  const fresh = policiesFor(derived.spec, schemas).filter((p) => !have.has(p.name));
  if (fresh.length === 0) return null;
  return {
    path: `supabase/migrations/${wyrdStampAfter(files, now)}_wyrd_roles_cliente.sql`,
    policies: fresh.map((p) => p.name),
    sql: `-- Wyrd · roles: cada clienta ve SÓLO sus propias filas (lo genera Wyrd; no se edita a mano).\n` +
      `-- Tablas que leen las páginas del panel de cliente: ${[...new Set(fresh.map((p) => p.table))].join(', ')}.\n\n` +
      fresh.map((p) => p.sql).join('\n\n') + '\n',
  };
}
