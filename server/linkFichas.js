// ---------------------------------------------------------------------------
// «Vincular» (pestaña Roles), 2026-10-22 — diseño «Formularios, cuentas y preparación para correos», bloque D.
//
// Caso: una clienta reservó SIN cuenta (el formulario público creó su ficha por correo) y después se registró sola, o el
// dueño le creó la cuenta con otra ficha. Hay dos fichas del mismo correo: una SIN cuenta (con sus reservas) y otra CON
// cuenta. «Vincular» las junta:
//  - la ficha de la cuenta no existe → la ficha sin cuenta recibe el `user_id`;
//  - la ficha de la cuenta está vacía (nada apunta a ella) → se borra y la ficha sin cuenta recibe el `user_id`;
//  - las dos tienen datos → TODAS las llaves que apuntan a la ficha sin cuenta pasan a la ficha de la cuenta (las llaves se
//    leen del esquema, no se adivinan) y la sobrante se borra.
// Todo en UNA sentencia `do` (una transacción): si una llave única choca, no cambia nada.
// ANTES el dueño ve qué se junta (`previewLink`) y confirma; el resultado deja REGISTRO de lo movido y lo borrado.
//
// Este módulo no conoce Express ni la llave: recibe `run(sql)`. Los nombres de tabla/columna salen de lo que la base
// misma contesta (catálogo) y se entrecomillan; los valores se validan con una lista cerrada de caracteres.
// ---------------------------------------------------------------------------
import { normalizeEmail } from './projectRoles.js';

const SAFE_VALUE = /^[A-Za-z0-9-]{1,64}$/;
const SAFE_IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const qi = (name) => `"${String(name).replace(/"/g, '""')}"`;
const ql = (value) => `'${String(value).replace(/'/g, "''")}'`;
const tbl = (name) => `${qi('public')}.${qi(name)}`;

/** Fichas sin cuenta de una ficha (para saber cuáles se pueden vincular). */
export const orphansQuery = (ficha) =>
  `select ${qi(ficha.pk)}::text as id, ${qi(ficha.emailColumn)} as email from ${tbl(ficha.table)} where ${qi(ficha.linkColumn)} is null limit 500`;

/** Llaves foráneas (de una sola columna) que apuntan a la tabla de la ficha. */
const foreignKeysQuery = (ficha) => `
select cl.relname as table_name, a.attname as column_name, array_length(c.conkey, 1) as ncols
from pg_constraint c
join pg_class cl on cl.oid = c.conrelid
join pg_namespace n on n.oid = cl.relnamespace
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
where c.contype = 'f' and c.confrelid = ${ql(`${tbl(ficha.table)}`)}::regclass and n.nspname = 'public'`;

/**
 * Pares cuenta ↔ ficha sin cuenta del mismo correo (los que la pestaña ofrece vincular).
 * @param {{ id: string, email: string }[]} users
 * @param {Map<string, { id: string, email: string }[]>} orphansByTable
 */
export function linkableFrom(users, orphansByTable) {
  const out = [];
  for (const [table, orphans] of orphansByTable) {
    for (const o of orphans) {
      const user = users.find((u) => normalizeEmail(u.email) === normalizeEmail(o.email));
      if (user) out.push({ table, userId: user.id, email: normalizeEmail(user.email), orphanId: String(o.id) });
    }
  }
  return out;
}

const countQuery = (fk, id) => `select count(*)::int as n from ${tbl(fk.table_name)} where ${qi(fk.column_name)} = ${ql(id)}`;

/**
 * Qué se juntaría. No cambia nada.
 * @returns {Promise<{ ok: true, plan: object } | { ok: false, error: string }>}
 */
export async function previewLink(run, state, { table, userId, orphanId }) {
  const ficha = state?.fichas?.find((f) => f.table === table);
  if (!ficha || !ficha.emailColumn || !SAFE_IDENT.test(ficha.table) || !SAFE_IDENT.test(ficha.pk)) return { ok: false, error: 'bad_ficha' };
  if (!SAFE_VALUE.test(String(userId ?? '')) || !SAFE_VALUE.test(String(orphanId ?? ''))) return { ok: false, error: 'bad_ids' };
  const user = state.users.find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'no_user' };

  const orphan = await run(`select ${qi(ficha.pk)}::text as id, ${qi(ficha.emailColumn)} as email from ${tbl(ficha.table)} where ${qi(ficha.pk)}::text = ${ql(orphanId)} and ${qi(ficha.linkColumn)} is null`);
  if (!orphan.ok) return { ok: false, error: 'read_failed' };
  if (orphan.rows.length !== 1 || normalizeEmail(orphan.rows[0].email) !== normalizeEmail(user.email)) return { ok: false, error: 'not_same_email' };

  const account = await run(`select ${qi(ficha.pk)}::text as id from ${tbl(ficha.table)} where ${qi(ficha.linkColumn)} = ${ql(userId)}`);
  if (!account.ok) return { ok: false, error: 'read_failed' };
  if (account.rows.length > 1) return { ok: false, error: 'ambiguous' };

  const fks = await run(foreignKeysQuery(ficha));
  if (!fks.ok) return { ok: false, error: 'read_failed' };
  if (fks.rows.some((f) => f.ncols !== 1 || !SAFE_IDENT.test(f.table_name) || !SAFE_IDENT.test(f.column_name))) return { ok: false, error: 'complex_fk' };

  const accountId = account.rows[0]?.id ?? null;
  const tally = async (id) => {
    const rows = [];
    for (const fk of fks.rows) {
      const c = await run(countQuery(fk, id));
      if (!c.ok) return null;
      if (c.rows[0].n > 0) rows.push({ table: fk.table_name, column: fk.column_name, count: c.rows[0].n });
    }
    return rows;
  };
  const orphanRows = await tally(orphan.rows[0].id);
  const accountRows = accountId ? await tally(accountId) : [];
  if (orphanRows === null || accountRows === null) return { ok: false, error: 'read_failed' };

  const mode = !accountId ? 'link' : accountRows.length === 0 ? 'replace' : 'merge';
  return {
    ok: true,
    plan: {
      mode, table, userId, email: normalizeEmail(user.email), pk: ficha.pk, linkColumn: ficha.linkColumn,
      orphanId: orphan.rows[0].id, accountId, orphanRows, accountRows, fks: fks.rows,
    },
  };
}

/** La sentencia `do` de un plan (una transacción). */
export function buildLinkSql(plan) {
  const T = tbl(plan.table);
  const set = `update ${T} set ${qi(plan.linkColumn)} = ${ql(plan.userId)} where ${qi(plan.pk)}::text = ${ql(plan.orphanId)} and ${qi(plan.linkColumn)} is null`;
  const steps = [];
  if (plan.mode === 'replace') steps.push(`delete from ${T} where ${qi(plan.pk)}::text = ${ql(plan.accountId)}`, set);
  else if (plan.mode === 'link') steps.push(set);
  else {
    for (const fk of plan.fks) {
      steps.push(`update ${tbl(fk.table_name)} set ${qi(fk.column_name)} = ${ql(plan.accountId)} where ${qi(fk.column_name)}::text = ${ql(plan.orphanId)}`);
    }
    steps.push(`delete from ${T} where ${qi(plan.pk)}::text = ${ql(plan.orphanId)}`);
  }
  return `do $wyrd$ begin\n${steps.map((s) => `  ${s};`).join('\n')}\nend $wyrd$`;
}

/**
 * Junta las dos fichas. Devuelve el registro de lo movido y lo borrado.
 * @returns {Promise<{ ok: true, log: object } | { ok: false, error: string, detail?: string }>}
 */
export async function applyLink(run, state, input) {
  const preview = await previewLink(run, state, input);
  if (!preview.ok) return preview;
  const { plan } = preview;
  const done = await run(buildLinkSql(plan));
  if (!done.ok) return { ok: false, error: 'link_conflict', detail: done.error };
  const log = {
    mode: plan.mode, table: plan.table, userId: plan.userId, email: plan.email,
    moved: plan.mode === 'merge' ? plan.orphanRows : [],
    deleted: plan.mode === 'merge' ? [{ table: plan.table, id: plan.orphanId }] : plan.mode === 'replace' ? [{ table: plan.table, id: plan.accountId }] : [],
  };
  return { ok: true, log };
}

/** Lo que la pestaña ofrece vincular. Nunca lanza: si algo no se puede leer, no ofrece nada. */
export async function readLinkable(run, state) {
  const byTable = new Map();
  for (const ficha of state?.fichas ?? []) {
    if (!ficha.emailColumn || !SAFE_IDENT.test(ficha.table) || !SAFE_IDENT.test(ficha.pk) || !SAFE_IDENT.test(ficha.emailColumn)) continue;
    const orphans = await run(orphansQuery(ficha));
    if (orphans.ok) byTable.set(ficha.table, orphans.rows);
  }
  return linkableFrom(state?.users ?? [], byTable);
}
