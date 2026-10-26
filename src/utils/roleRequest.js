/**
 * roleRequest — roles genéricos, fase 2, flujo del chat (2026-10-26).
 *
 * El dueño pide un rol y lo que debe poder hacer. La IA SÓLO traduce eso a una especificación (roleSpec.js); Wyrd la valida sin
 * IA y escribe la migración con plantillas fijas. Nada aquí depende del nombre del rol ni de qué rol se pida: la seguridad está
 * en el validador (nunca roles/user_roles/auth, nunca escritura directa, sólo columnas que existen y no son de uso interno).
 */

import { tableSchemas } from './publicFormGuard.js';
import { isMigrationPath } from './migrationPath.js';
import {
  BASE_ROLES, validateRoleSpec, resolveSpec, policiesFor, actionsFor, roleRowSql, wyrdStampAfter,
} from './roleSpec.js';
import { planRolePanel, MANIFEST_PATH } from './rolePanel.js';
import { roleSegment } from './appAssembler.js';

const HIDDEN_TABLES = new Set(['roles', 'user_roles']);
const MAX_TABLES = 40;

/** El esquema del proyecto en una línea por tabla, para que la IA no invente tablas ni columnas. */
export function schemaForPrompt(schemas) {
  const lines = [];
  for (const [table, info] of schemas ?? []) {
    if (HIDDEN_TABLES.has(table) || lines.length >= MAX_TABLES) continue;
    const cols = [...info.cols].map(([name, c]) => {
      const tags = [c.isPk ? 'pk' : '', c.refAuthUsers ? 'user' : c.refTable ? `→${c.refTable}` : '', c.values ? `[${c.values.join('|')}]` : ''].filter(Boolean);
      return tags.length > 0 ? `${name}(${tags.join(' ')})` : name;
    });
    lines.push(`${table}: ${cols.join(', ')}`);
  }
  return lines.join('\n');
}

export function roleSystemPrompt(schemas) {
  return `You turn a business owner's request for a NEW USER ROLE into a JSON role spec for their website's database. Output ONLY JSON, no prose.

Vocabulary (the ONLY things a role can have):
- "rol": lowercase snake_case id, max 30 chars (e.g. "recepcion", "sub_admin"). "nombre": human name in the owner's language.
- "tablas": { "<table>": ["leer_todas"] or ["leer_propias"] }. leer_todas = sees every row; leer_propias = sees only rows that belong to the user (needs a column that leads to the user, marked "user" or →table below). "*" means every table.
- "acciones": { "<table>": [ actions ] } — the ONLY way a role may write. A table with actions must also be in "tablas". Actions:
  {"tipo":"crear","columnas":["col",...]}  (or "columnas":"*")
  {"tipo":"editar_campos","columnas":["col",...]}  (or "columnas":"*")
  {"tipo":"cambiar_estado","columna":"col","valores":["a","b"]}  (the role can only set those values)
  {"tipo":"borrar"}
  "*" also works as a table key in "acciones" (not with cambiar_estado).
- Never include tables "roles", "user_roles" or anything from auth. Never invent tables or columns: use only the schema below. A role never writes tables directly.

Answer with exactly ONE of:
{"spec": {"rol": "...", "nombre": "...", "tablas": {...}, "acciones": {...}, "no_cubierto": ["short plain description of anything asked that this vocabulary cannot express, e.g. filtering by branch"]}}
{"pregunta": "ONE short question, in the owner's language and plain words (no technical terms), asking what the role must be able to see or do"} — when the request does not say what the role can see/do, or it is too ambiguous to be safe.
{"otro_tema": true} — when the message is not about creating a role.
Be conservative: give the role only what the owner asked for. "no_cubierto" may be omitted when empty.

Project schema (table: column(tags)):
${schemaForPrompt(schemas)}`;
}

function extractJson(text) {
  const fenced = String(text ?? '').match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  const s = String(text ?? '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  return a !== -1 && b > a ? s.slice(a, b + 1) : '{}';
}

/** @returns {{ kind: 'spec', spec: any, uncovered: string[] } | { kind: 'ask', question: string } | { kind: 'other' } | { kind: 'bad' }} */
export function parseRoleAnswer(text) {
  let o;
  try { o = JSON.parse(extractJson(text)); } catch { return { kind: 'bad' }; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { kind: 'bad' };
  if (o.otro_tema === true) return { kind: 'other' };
  if (typeof o.pregunta === 'string' && o.pregunta.trim() !== '') return { kind: 'ask', question: o.pregunta.trim().slice(0, 400) };
  if (o.spec && typeof o.spec === 'object' && !Array.isArray(o.spec)) {
    const { no_cubierto: nc, ...spec } = o.spec;
    const uncovered = (Array.isArray(nc) ? nc : []).filter((x) => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 160)).slice(0, 5);
    return { kind: 'spec', spec, uncovered };
  }
  return { kind: 'bad' };
}

/**
 * Valida la especificación y arma la migración. Sin IA.
 * @param {any} spec
 * @param {Iterable<[string, string]>} files todo el proyecto
 * @returns {{ ok: true, spec: any, path: string, sql: string, policies: string[], actions: string[] }
 *   | { ok: false, errors: { code: string, detail?: string }[], ask: { table: string, level: string }[] }}
 */
export function planRole(spec, files, now = Date.now()) {
  const all = [...files];
  const schemas = tableSchemas(all.filter(([p]) => isMigrationPath(p)));
  if (BASE_ROLES.includes(spec?.rol)) return { ok: false, errors: [{ code: 'base_role', detail: String(spec.rol) }], ask: [] };
  const v = validateRoleSpec(spec, { schemas });
  if (!v.ok) return { ok: false, errors: v.errors, ask: [] };
  if (v.ask.length > 0) return { ok: false, errors: [], ask: v.ask };
  const resolved = resolveSpec(spec, schemas);
  const policies = policiesFor(spec, schemas);
  const actions = actionsFor(spec, schemas);
  const name = String(resolved.nombre).replace(/[\r\n]+/g, ' ');
  const sql = `-- Wyrd · rol "${name}" (${resolved.rol}): lo genera Wyrd, no se edita a mano.\n`
    + `-- La lectura va por política; la escritura sólo por las funciones de abajo (cada una comprueba el rol y sus columnas).\n\n`
    + [roleRowSql(resolved), ...policies.map((p) => p.sql), ...actions.map((a) => a.sql)].join('\n\n') + '\n';
  const path = `supabase/migrations/${wyrdStampAfter(all, now)}_wyrd_roles_${resolved.rol}.sql`;
  // La zona del rol (página, módulo, App.tsx) NO se escribe ahora: primero se aprueba y se aplica la migración, y entonces se crea
  // (applyRoleZone). Aquí sólo se comprueba que la ruta esté libre, para avisar antes, y se deja anotado qué rol espera su zona.
  const zone = planRolePanel(resolved, new Map(all));
  if ('error' in zone) return { ok: false, errors: [{ code: zone.error, detail: '/' + roleSegment(resolved.rol) }], ask: [] };
  const manifest = JSON.parse(all.find(([p]) => p === MANIFEST_PATH)[1]);
  const pending = { ...manifest, rolesPending: { ...(manifest.rolesPending ?? {}), [resolved.rol]: { path, spec: resolved } } };
  return {
    ok: true, spec: resolved, sql, path, route: zone.route,
    writes: new Map([[path, sql], [MANIFEST_PATH, JSON.stringify(pending, null, 2) + '\n']]),
    policies: policies.map((p) => p.name), actions: actions.map((a) => a.name),
  };
}

/**
 * Crea la zona de un rol cuya migración ya se aplicó (el dueño dijo «sí» a la pregunta de la cola).
 * @param {string} rol
 * @param {Map<string,string>} files el proyecto
 * @param {string[]} unapplied migraciones propuestas y NO aplicadas (según el chat)
 * @returns {{ kind: 'none' } | { kind: 'waiting', nombre: string, route: string }
 *   | { kind: 'error', code: string, route: string } | { kind: 'ok', nombre: string, route: string, writes: Map<string,string> }}
 */
export function applyRoleZone(rol, files, unapplied = []) {
  let rec;
  try { rec = JSON.parse(files.get(MANIFEST_PATH))?.rolesPending?.[rol]; } catch { rec = null; }
  if (!rec?.spec || typeof rec.path !== 'string') return { kind: 'none' };
  const route = '/' + roleSegment(rol);
  const nombre = String(rec.spec.nombre ?? rol);
  if (unapplied.includes(rec.path) || typeof files.get(rec.path) !== 'string') return { kind: 'waiting', nombre, route };
  const zone = planRolePanel(rec.spec, files);
  if ('error' in zone) return { kind: 'error', code: zone.error, route };
  return { kind: 'ok', nombre, route, writes: zone.writes };
}

const list = (a) => a.join(', ');

/** El resumen en palabras simples de lo que podrá hacer el rol. `t` = tr(clave, vars). */
export function describeRole(plan, uncovered, t) {
  const lines = [t('roles.summary.head', { name: plan.spec.nombre })];
  for (const [table, levels] of Object.entries(plan.spec.tablas)) {
    if (levels.length === 0) continue; // lista vacía = sin acceso: no se menciona
    const parts = [t(levels.includes('leer_todas') ? 'roles.summary.readAll' : 'roles.summary.readOwn')];
    for (const a of plan.spec.acciones?.[table] ?? []) {
      if (a.tipo === 'crear') parts.push(t('roles.summary.crear', { cols: list(a.columnas) }));
      else if (a.tipo === 'editar_campos') parts.push(t('roles.summary.editar', { cols: list(a.columnas) }));
      else if (a.tipo === 'cambiar_estado') parts.push(t('roles.summary.estado', { col: a.columna, vals: list(a.valores) }));
      else parts.push(t('roles.summary.borrar'));
    }
    lines.push(`• ${table}: ${parts.join('; ')}`);
  }
  lines.push(t('roles.summary.never'));
  if (uncovered.length > 0) lines.push(t('roles.summary.uncovered', { items: list(uncovered) }));
  lines.push(t('roles.summary.zone', { route: plan.route }));
  lines.push(t('roles.summary.apply'));
  return lines.join('\n');
}

/** Los errores de validación en palabras simples. */
export function explainRoleErrors(errors, t) {
  const seen = new Set();
  const out = [];
  for (const e of errors) {
    const text = t(`roles.err.${e.code}`, { detail: e.detail ?? '' });
    const line = text.startsWith('roles.err.') ? t('roles.err.invalidSpec') : text;
    if (!seen.has(line)) { seen.add(line); out.push(line); }
  }
  return out.slice(0, 4).join(' ');
}
