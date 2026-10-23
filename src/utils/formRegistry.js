/**
 * formRegistry — registro de los formularios públicos del sitio en `site.json` (2026-10-22, diseño «Formularios, cuentas y
 * preparación para correos», bloque D). Sin modelo, sin red: se lee del código.
 *
 *   formularios: [{ id, tipo: 'lead' | 'reserva', tabla | funcion, escribe?, campoCorreo, campoNombre }]
 *
 * `escribe` (reserva): las tablas donde la función hace `insert into`, leídas de su SQL con el mismo lector que el guard
 * de funciones públicas. Sin función legible en las migraciones no hay `escribe` (y ese formulario no recibe panel).
 *
 * Hoy NO se envía ningún correo. El registro existe para que el contrato futuro (acuse al visitante + aviso al dueño con
 * Resend, límite de envío por formulario/IP, enlace automático al confirmar el correo) sepa de dónde sale cada correo sin
 * volver a adivinarlo.
 *  - lead: `.from('tabla').insert({…})` desde una página pública;
 *  - reserva: `.rpc('funcion', {…})` desde una página pública (la función de la receta).
 *
 * shortcut: sólo `.from('literal')` y `.rpc('literal', { objeto literal })`; un formulario armado de otra forma no se
 * registra (no se inventa), subir si aparece. `.insert(variable)` se registra sólo si la tabla está en las migraciones
 * (sus campos = las columnas obligatorias).
 */
import { writesInCode } from './columnContract.js';
import { parseSiteData, SITE_JSON } from './siteData.js';
import { functionsInSql } from './publicFunctionGuard.js';
import { tableSchemas } from './publicFormGuard.js';
import { norm } from './columnContract.js';

const PUBLIC_CODE = /^src\/.+\.(tsx?|jsx?)$/;
const NOT_PUBLIC = /\/(admin|cliente)\/|^src\/modules\/|\.test\./;
const EMAIL_KEY = /^(_|p_)?(email|correo|mail|correo_electronico)$/i;
const NAME_KEY = /^(_|p_)?(nombre|name|full_name|nombre_completo)$/i;
const RPC = /\.rpc\(\s*(['"`])([A-Za-z_]\w*)\1\s*,\s*\{([^}]*)\}/g;

const keysOf = (objectBody) => [...objectBody.matchAll(/(?:^|[,{\s])([A-Za-z_]\w*)\s*(?::|,|$)/g)].map((m) => m[1]);
const firstMatch = (keys, re) => keys.find((k) => re.test(k)) ?? null;
const MIGRATION = /^supabase\/migrations\/.+\.sql$/;

/** nombre de función → tablas donde inserta (la última definición, en orden de migración, manda). */
function insertTargetsByFunction(files) {
  const out = new Map();
  const migrations = [...(files ?? [])].filter(([p, c]) => MIGRATION.test(p) && typeof c === 'string').sort(([a], [b]) => a.localeCompare(b));
  for (const [path, sql] of migrations) {
    for (const fn of functionsInSql(sql, path)) {
      if (fn.unreadable) continue;
      out.set(norm(fn.name), [...new Set([...fn.body.matchAll(/\binsert\s+into\s+("[^"]+"|[\w.]+)/gi)].map((t) => norm(t[1])))]);
    }
  }
  return out;
}

/** @returns {{ id: string, tipo: 'lead' | 'reserva', tabla?: string, funcion?: string, escribe?: string[], campoCorreo: string | null, campoNombre: string | null }[]} */
export function collectForms(files) {
  const byId = new Map();
  const targets = insertTargetsByFunction(files);
  let schemas = null;
  for (const [path, content] of files ?? []) {
    if (!PUBLIC_CODE.test(path) || NOT_PUBLIC.test(path) || typeof content !== 'string') continue;
    for (const w of writesInCode(content)) {
      if (w.op !== 'insert') continue;
      // `.insert(values)` (así lo escribe la receta): los campos son las columnas obligatorias de la tabla, si la migración está.
      schemas ??= tableSchemas([...(files ?? [])]);
      const keys = w.keys ?? schemas.get(w.table)?.required.map((r) => r.column) ?? null;
      if (!keys) continue;
      const id = `lead-${w.table}`;
      if (!byId.has(id)) byId.set(id, { id, tipo: 'lead', tabla: w.table, campoCorreo: firstMatch(keys, EMAIL_KEY), campoNombre: firstMatch(keys, NAME_KEY) });
    }
    for (const m of content.matchAll(RPC)) {
      const id = `reserva-${m[2]}`;
      const keys = keysOf(m[3]);
      const escribe = targets.get(norm(m[2]));
      if (!byId.has(id)) byId.set(id, { id, tipo: 'reserva', funcion: m[2], ...(escribe?.length ? { escribe } : {}), campoCorreo: firstMatch(keys, EMAIL_KEY), campoNombre: firstMatch(keys, NAME_KEY) });
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * El site.json con `formularios` al día, o null si no hay que cambiar nada (sin site.json, o ya está igual).
 * @param {Map<string, string>} files todo el proyecto, ya con lo que escribió este pedido
 */
export function siteJsonWithForms(files) {
  const raw = files.get(SITE_JSON);
  const data = parseSiteData(raw);
  if (!data) return null;
  const forms = collectForms(files);
  if (forms.length === 0 && data.formularios === undefined) return null;
  if (JSON.stringify(data.formularios ?? []) === JSON.stringify(forms)) return null;
  return JSON.stringify({ ...data, formularios: forms }, null, 2) + '\n';
}
