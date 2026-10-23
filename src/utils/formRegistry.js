/**
 * formRegistry — registro de los formularios públicos del sitio en `site.json` (2026-10-22, diseño «Formularios, cuentas y
 * preparación para correos», bloque D). Sin modelo, sin red: se lee del código.
 *
 *   formularios: [{ id, tipo: 'lead' | 'reserva', tabla | funcion, campoCorreo, campoNombre }]
 *
 * Hoy NO se envía ningún correo. El registro existe para que el contrato futuro (acuse al visitante + aviso al dueño con
 * Resend, límite de envío por formulario/IP, enlace automático al confirmar el correo) sepa de dónde sale cada correo sin
 * volver a adivinarlo.
 *  - lead: `.from('tabla').insert({…})` desde una página pública;
 *  - reserva: `.rpc('funcion', {…})` desde una página pública (la función de la receta).
 *
 * shortcut: sólo `.from('literal')` y `.rpc('literal', { objeto literal })`; un formulario armado de otra forma no se
 * registra (no se inventa), subir si aparece.
 */
import { writesInCode } from './columnContract.js';
import { parseSiteData, SITE_JSON } from './siteData.js';

const PUBLIC_CODE = /^src\/.+\.(tsx?|jsx?)$/;
const NOT_PUBLIC = /\/(admin|cliente)\/|^src\/modules\/|\.test\./;
const EMAIL_KEY = /^(_|p_)?(email|correo|mail|correo_electronico)$/i;
const NAME_KEY = /^(_|p_)?(nombre|name|full_name|nombre_completo)$/i;
const RPC = /\.rpc\(\s*(['"`])([A-Za-z_]\w*)\1\s*,\s*\{([^}]*)\}/g;

const keysOf = (objectBody) => [...objectBody.matchAll(/(?:^|[,{\s])([A-Za-z_]\w*)\s*(?::|,|$)/g)].map((m) => m[1]);
const firstMatch = (keys, re) => keys.find((k) => re.test(k)) ?? null;

/** @returns {{ id: string, tipo: 'lead' | 'reserva', tabla?: string, funcion?: string, campoCorreo: string | null, campoNombre: string | null }[]} */
export function collectForms(files) {
  const byId = new Map();
  for (const [path, content] of files ?? []) {
    if (!PUBLIC_CODE.test(path) || NOT_PUBLIC.test(path) || typeof content !== 'string') continue;
    for (const w of writesInCode(content)) {
      if (w.op !== 'insert' || !w.keys) continue;
      const id = `lead-${w.table}`;
      if (!byId.has(id)) byId.set(id, { id, tipo: 'lead', tabla: w.table, campoCorreo: firstMatch(w.keys, EMAIL_KEY), campoNombre: firstMatch(w.keys, NAME_KEY) });
    }
    for (const m of content.matchAll(RPC)) {
      const id = `reserva-${m[2]}`;
      const keys = keysOf(m[3]);
      if (!byId.has(id)) byId.set(id, { id, tipo: 'reserva', funcion: m[2], campoCorreo: firstMatch(keys, EMAIL_KEY), campoNombre: firstMatch(keys, NAME_KEY) });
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
