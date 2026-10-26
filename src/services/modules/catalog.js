/**
 * Catálogo de módulos de infraestructura (2026-10-20).
 *
 * Un módulo NO es un kit. Los kits (src/services/kits) son piezas de interfaz y
 * tienen una regla estricta: nada de base de datos. Un módulo es infraestructura
 * que Wyrd entrega ya hecha: archivos de código que SÍ hablan con la base y SQL
 * versionado. Primero cuentas (accounts); después la tienda.
 *
 * Reglas (las vigila server/modules.test.js):
 *  - sólo se instalan si el candado de infraestructura lo permite; nunca por omisión;
 *  - un módulo puede importar `{ supabase } from '@/lib/supabase'` y nada más del
 *    exterior: ni createClient ni llaves (lista MODULES_WITH_SUPABASE);
 *  - su SQL es idempotente y versionado, y pasa por el mismo "Aplicar" que
 *    cualquier migración;
 *  - la IA no escribe ninguno de sus archivos.
 */

import { ACCOUNTS_MODULE } from './accounts.js';
import { ADMIN_PANEL_MODULE } from './adminPanel.js';
import { CLIENT_PANEL_MODULE } from './clientPanel.js';
import { ROLE_PANEL_MODULE } from './rolePanel.js';

export const MODULE_MANIFEST_PATH = 'src/modules/manifest.json';

/** @type {Array<{ id: string, kind: string, version: string, files: {path:string,content:string}[], sql: {since:string,path:string,content:string}[], contract: object }>} */
export const MODULES = [ACCOUNTS_MODULE, ADMIN_PANEL_MODULE, CLIENT_PANEL_MODULE, ROLE_PANEL_MODULE];

/** Los únicos módulos que pueden importar { supabase } from '@/lib/supabase'. */
export const MODULES_WITH_SUPABASE = Object.freeze(['accounts', 'admin-panel', 'client-panel', 'role-panel']);

const ROLE_NAME = /^[a-z][a-z0-9_]{1,30}$/;

/**
 * Migración de Wyrd para un rol nuevo ("empleado"). Un valor de enum no se
 * puede quitar en Postgres: por eso el rol entra por aquí, con candado, y no
 * como edición suelta de la IA. null si el nombre no es válido.
 * @param {string} role
 * @param {string} stamp  14 dígitos (AAAAMMDDHHMMSS)
 */
export function roleMigration(role, stamp) {
  if (!ROLE_NAME.test(String(role)) || !/^\d{14}$/.test(String(stamp))) return null;
  return {
    path: `supabase/migrations/${stamp}_wyrd_role_${role}.sql`,
    content: `-- Wyrd · rol nuevo "${role}" (idempotente)\nalter type public.app_role add value if not exists '${role}';\n`,
  };
}

/** Rutas que sólo escribe Wyrd (la IA no): archivos y SQL de los módulos, el manifiesto y las migraciones de rol. */
export function isModulePath(path, catalog = MODULES, manifestPath = MODULE_MANIFEST_PATH) {
  const p = String(path ?? '').trim().replace(/^\.?\//, '');
  // Cualquier migración con nombre de Wyrd (`<sello>_wyrd_…`) es de Wyrd, no de la IA.
  if (p === manifestPath || /^supabase\/migrations\/\d{14}_wyrd_[a-z0-9_]+\.sql$/.test(p)) return true;
  return catalog.some((m) => m.files.some((f) => f.path === p));
}

/**
 * Una migración con nombre de Wyrd (`<sello>_wyrd_*.sql`) que NO es del catálogo: si la escribió la IA se descarta.
 * (Las del catálogo vuelven a su texto oficial en materializeModules.)
 */
export function isUncatalogedWyrdSql(path, catalog = MODULES) {
  const p = String(path ?? '').trim().replace(/^\.?\//, '');
  return /^supabase\/migrations\/\d{14}_wyrd_[a-z0-9_]+\.sql$/.test(p) && !catalog.some((m) => m.sql.some((s) => s.path === p));
}
