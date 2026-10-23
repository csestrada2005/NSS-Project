// ---------------------------------------------------------------------------
// Pestaña "Roles" (Ajustes → Base de datos), 2026-10-14, Samuel.
//
// Crear usuarios con su rol en la base DEL PROYECTO, sin IA ni SQL. Resuelve
// el primer admin (la función de alta exige que quien llama ya sea admin) y
// la ficha enlazada (Fisio Norte 9ff6c2da: un paciente necesita además su
// fila en `clientes` con `user_id`, o nunca entra a su panel).
//
// Decisiones de Samuel: la contraseña la escribe el dueño; la ficha se crea
// sola con lo que se sabe (nombre, correo, teléfono) y el formulario pide
// sólo los obligatorios que falten; NO se crean tipos de rol nuevos (eso lo
// hace la IA en el chat).
//
// Este módulo no conoce Express ni la llave: recibe `run(sql)` (consultas de
// sólo lectura con SQL fijo) y `client` (supabase-js con service_role del
// proyecto). Lo que escribe va por la API (auth.admin, .from().insert()),
// nunca por SQL armado con datos del usuario.
// ---------------------------------------------------------------------------

/** ¿Existe la tabla de roles del módulo de cuentas 2.0 (public.roles)? */
export const ROLES_TABLE_QUERY = "select to_regclass('public.roles') is not null as has_table";

/** Los roles (módulo de cuentas 2.0): admin y cliente primero, luego por nombre. */
export const ROLES_QUERY = `
select id, nombre from public.roles
order by (id = 'admin') desc, (id = 'cliente') desc, id`;

/** Tipo del `role` de user_roles y sus valores (el enum de Nebu, app_role): proyectos con el módulo 1.0, antes de pasar a la tabla roles. */
export const ROLE_TYPE_QUERY = `
select t.typname as type_name,
       coalesce(json_agg(e.enumlabel order by e.enumsortorder) filter (where e.enumlabel is not null), '[]'::json) as labels
from information_schema.columns c
join pg_type t on t.typname = c.udt_name
left join pg_enum e on e.enumtypid = t.oid
where c.table_schema = 'public' and c.table_name = 'user_roles' and c.column_name = 'role'
group by t.typname`;

export const USERS_QUERY = `
select u.id, u.email, u.created_at,
       coalesce(json_agg(r.role::text order by r.role::text) filter (where r.role is not null), '[]'::json) as roles
from auth.users u
left join public.user_roles r on r.user_id = u.id
group by u.id, u.email, u.created_at
order by u.created_at`;

/** Tablas de public con UNA columna que apunta a auth.users, su llave primaria y todas sus columnas. */
export const LINKED_TABLES_QUERY = `
with linked as (
  select cl.relname as table_name, a.attname as link_column,
         exists (select 1 from pg_index i
                 where i.indrelid = c.conrelid and i.indisunique and i.indnatts = 1 and i.indkey[0] = a.attnum) as one_per_user,
         (select pa.attname from pg_index pi join pg_attribute pa on pa.attrelid = pi.indrelid and pa.attnum = pi.indkey[0]
          where pi.indrelid = c.conrelid and pi.indisprimary and pi.indnatts = 1) as pk_column
  from pg_constraint c
  join pg_class cl on cl.oid = c.conrelid
  join pg_namespace n on n.oid = cl.relnamespace
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and n.nspname = 'public'
    and array_length(c.conkey, 1) = 1 and cl.relname <> 'user_roles'
)
select l.table_name, l.link_column, l.one_per_user, l.pk_column,
       col.column_name, col.data_type, col.is_nullable, col.column_default, col.is_identity, col.is_generated
from linked l
join information_schema.columns col on col.table_schema = 'public' and col.table_name = l.table_name
order by l.table_name, col.ordinal_position`;

/** Lo que Wyrd sabe de la persona y en qué columnas puede ir. */
export const KNOWN_FIELDS = Object.freeze({
  email: ['email', 'correo', 'mail', 'correo_electronico'],
  name: ['nombre', 'name', 'full_name', 'nombre_completo', 'display_name'],
  phone: ['telefono', 'phone', 'tel', 'celular', 'phone_number'],
});
const knownFieldOf = (column) =>
  Object.entries(KNOWN_FIELDS).find(([, names]) => names.includes(column))?.[0] ?? null;

const PROFILE_TABLE = /^(profiles?|perfil(es)?|users?_profiles?)$/;

/**
 * Fichas: tablas con UNA fila por usuario (la columna enlazada es única o PK) o, aunque la receta vieja no pusiera la
 * llave única, con la columna de correo (`clientes.user_id` + `clientes.email`, 5.º intento del check, 2026-10-22).
 * `citas.patient_id` (varias por usuario y sin correo) no es ficha.
 * @param {object[]} rows  filas de LINKED_TABLES_QUERY
 */
export function fichaTablesFrom(rows) {
  const emailTables = new Set((rows ?? []).filter((r) => knownFieldOf(r.column_name) === 'email').map((r) => r.table_name));
  const byTable = new Map();
  for (const r of rows ?? []) {
    if (!r.one_per_user && !emailTables.has(r.table_name)) continue;
    if (!byTable.has(r.table_name)) {
      byTable.set(r.table_name, { table: r.table_name, linkColumn: r.link_column, pk: r.pk_column || 'id', columns: [] });
    }
    const t = byTable.get(r.table_name);
    if (r.column_name === r.link_column) continue;
    const required = r.is_nullable === 'NO' && r.column_default == null &&
      r.is_identity !== 'YES' && (r.is_generated ?? 'NEVER') === 'NEVER';
    t.columns.push({ name: r.column_name, type: r.data_type, required, known: knownFieldOf(r.column_name) });
  }
  return [...byTable.values()].map((t) => ({
    ...t,
    profile: PROFILE_TABLE.test(t.table),
    emailColumn: t.columns.find((c) => c.known === 'email')?.name ?? null,
    // Lo que el formulario tiene que preguntar: obligatorios que Wyrd no sabe rellenar.
    ask: t.columns.filter((c) => c.required && !c.known).map((c) => ({ name: c.name, type: c.type })),
    // Obligatorios que sí sabe rellenar pero sólo si el dueño los escribe (nombre, teléfono).
    needs: [...new Set(t.columns.filter((c) => c.required && c.known && c.known !== 'email').map((c) => c.known))],
  }));
}

/** ¿Qué fichas se crean por defecto para un rol? Admin: sólo perfiles; el resto, todas. */
export function defaultFichas(fichaTables, role) {
  return fichaTables.filter((t) => role !== 'admin' || t.profile).map((t) => t.table);
}

/** Fila de una ficha con lo que se sabe y lo que el dueño escribió. */
export function buildFichaRow(ficha, { userId, email, name, phone, extra = {} }) {
  const known = { email, name, phone };
  const row = { [ficha.linkColumn]: userId };
  for (const c of ficha.columns) {
    const value = c.known ? known[c.known] : extra[c.name];
    if (value !== undefined && value !== null && String(value).trim() !== '') row[c.name] = String(value).trim();
  }
  return row;
}

/** Estado de la pestaña: roles, usuarios y fichas. Nunca lanza. */
export async function readRolesState(run) {
  // Los roles viven en la TABLA roles (módulo de cuentas 2.0); un proyecto que aún no la tiene usa el enum de antes.
  const hasTable = await run(ROLES_TABLE_QUERY);
  if (!hasTable.ok) return { status: 'error', error: hasTable.error };
  let roles;
  let names = {};
  if (hasTable.rows[0]?.has_table === true) {
    const rows = await run(ROLES_QUERY);
    if (!rows.ok) return { status: 'error', error: rows.error };
    roles = rows.rows.map((r) => r.id).filter((id) => typeof id === 'string');
    names = Object.fromEntries(rows.rows.filter((r) => typeof r.id === 'string').map((r) => [r.id, r.nombre ?? r.id]));
  } else {
    const typeRows = await run(ROLE_TYPE_QUERY);
    if (!typeRows.ok) return { status: 'error', error: typeRows.error };
    const type = typeRows.rows[0];
    if (!type) return { status: 'no-roles' };
    roles = Array.isArray(type.labels) ? type.labels : [];
  }
  if (roles.length === 0) return { status: 'no-roles' };
  const [users, linked] = await Promise.all([run(USERS_QUERY), run(LINKED_TABLES_QUERY)]);
  if (!users.ok) return { status: 'error', error: users.error };
  return {
    status: 'ready',
    roles,
    roleNames: names,
    users: users.rows.map((u) => ({ id: u.id, email: u.email, createdAt: u.created_at, roles: Array.isArray(u.roles) ? u.roles : [] })),
    fichas: linked.ok ? fichaTablesFrom(linked.rows) : [],
  };
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Correo comparable: sin espacios ni mayúsculas (igual que el índice de la ficha sin cuenta). */
export const normalizeEmail = (e) => String(e ?? '').trim().toLowerCase();
const escapeLike = (s) => s.replace(/[\%_]/g, (c) => `\${c}`);

/**
 * La ficha SIN cuenta que ya tiene ese correo (la que el formulario público creó): se enlaza en vez de crear otra.
 * Sólo si hay exactamente una; con dos o más no se adivina (se crea la ficha nueva).
 * @returns {Promise<object | null>} la fila (llave primaria y correo) o null
 */
async function orphanFichaByEmail(client, ficha, email) {
  if (!ficha.emailColumn) return null;
  const { data, error } = await client.from(ficha.table).select(`${ficha.pk},${ficha.emailColumn}`)
    .is(ficha.linkColumn, null).ilike(ficha.emailColumn, escapeLike(email));
  if (error || !Array.isArray(data)) return null;
  const same = data.filter((r) => normalizeEmail(r[ficha.emailColumn]) === email);
  return same.length === 1 ? same[0] : null;
}

/**
 * Valida un alta contra el estado real (roles y fichas leídos de la base).
 * @returns {string | null} código de error, o null si vale
 */
export function validateNewUser(state, input) {
  if (state?.status !== 'ready') return 'no_roles';
  if (!EMAIL.test(String(input?.email ?? ''))) return 'bad_email';
  if (String(input?.password ?? '').length < 8) return 'short_password';
  if (!state.roles.includes(input?.role)) return 'bad_role';
  for (const table of input?.fichas ?? []) {
    const ficha = state.fichas.find((f) => f.table === table);
    if (!ficha) return 'bad_ficha';
    for (const known of ficha.needs ?? []) {
      if (String(input?.[known] ?? '').trim() === '') return 'missing_field';
    }
    for (const col of ficha.ask) {
      const v = input?.extra?.[table]?.[col.name];
      if (v === undefined || v === null || String(v).trim() === '') return 'missing_field';
    }
  }
  return null;
}

/**
 * Crea cuenta + rol + fichas. Si algo falla después de crear la cuenta, se
 * deshace todo (no quedan cuentas a medias).
 * @returns {Promise<{ ok: true, userId: string } | { ok: false, error: string, detail?: string }>}
 */
export async function createProjectUser(client, state, input) {
  const invalid = validateNewUser(state, input);
  if (invalid) return { ok: false, error: invalid };
  const email = normalizeEmail(input.email);
  const { data, error } = await client.auth.admin.createUser({ email, password: input.password, email_confirm: true });
  if (error || !data?.user) return { ok: false, error: 'create_failed', detail: error?.message };
  const userId = data.user.id;
  const created = [];
  const undo = async () => {
    for (const { table, linkColumn, linked } of created.reverse()) {
      // Una ficha que ya existía no se borra: se le quita el enlace.
      if (linked) await client.from(table).update({ [linkColumn]: null }).eq(linked.pk, linked.id);
      else await client.from(table).delete().eq(linkColumn, userId);
    }
    await client.auth.admin.deleteUser(userId);
  };
  const { error: roleErr } = await client.from('user_roles').insert({ user_id: userId, role: input.role });
  if (roleErr) { await undo(); return { ok: false, error: 'role_failed', detail: roleErr.message }; }
  for (const table of input.fichas ?? []) {
    const ficha = state.fichas.find((f) => f.table === table);
    // Un rol de cliente con una ficha sin cuenta del mismo correo (la de su reserva) la toma; no se crea otra.
    const orphan = await orphanFichaByEmail(client, ficha, email);
    if (orphan) {
      const { error: linkErr } = await client.from(table).update({ [ficha.linkColumn]: userId }).eq(ficha.pk, orphan[ficha.pk]).is(ficha.linkColumn, null);
      if (linkErr) { await undo(); return { ok: false, error: 'ficha_failed', detail: `${table}: ${linkErr.message}` }; }
      created.push({ ...ficha, linked: { pk: ficha.pk, id: orphan[ficha.pk] } });
      continue;
    }
    const row = buildFichaRow(ficha, { userId, email, name: input.name, phone: input.phone, extra: input.extra?.[table] });
    const { error: fichaErr } = await client.from(table).insert(row);
    if (fichaErr) { await undo(); return { ok: false, error: 'ficha_failed', detail: `${table}: ${fichaErr.message}` }; }
    created.push(ficha);
  }
  return { ok: true, userId };
}

/** Da o quita un rol que ya existe en la base. */
export async function setUserRole(client, state, { userId, role, assign }) {
  if (state?.status !== 'ready' || !state.roles.includes(role)) return { ok: false, error: 'bad_role' };
  if (assign) {
    const { error } = await client.from('user_roles').insert({ user_id: userId, role });
    if (error && error.code !== '23505') return { ok: false, error: 'role_failed', detail: error.message };
  } else {
    const { error } = await client.from('user_roles').delete().eq('user_id', userId).eq('role', role);
    if (error) return { ok: false, error: 'role_failed', detail: error.message };
  }
  return { ok: true };
}

/** Borra la cuenta sólo si el dueño tecleó su correo exacto. */
export async function deleteProjectUser(client, { userId, confirmEmail }) {
  const { data, error } = await client.auth.admin.getUserById(userId);
  if (error || !data?.user) return { ok: false, error: 'not_found' };
  if (String(confirmEmail ?? '').trim().toLowerCase() !== String(data.user.email ?? '').toLowerCase()) {
    return { ok: false, error: 'confirm_mismatch' };
  }
  const { error: delErr } = await client.auth.admin.deleteUser(userId);
  if (delErr) return { ok: false, error: 'delete_failed', detail: delErr.message };
  return { ok: true };
}
