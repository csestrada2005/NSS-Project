/**
 * rolePanel — Wyrd arma la zona de un rol creado por el dueño (2026-10-26, roles fase 2, entrega 5c). Sin modelo, sin red.
 *
 * Qué escribe, desde la especificación ya validada del rol (roleSpec.js) y el esquema de las migraciones:
 *  - `src/modules/role-panel/roles.ts`: por rol, sus tablas, columnas, estados y SÓLO las acciones declaradas (se regenera entero).
 *  - `src/pages/roles/<Rol>.tsx`: la página (monta <RolePanelPage>); si ya existe no se pisa (el dueño pudo cambiar cómo se ve).
 *  - los dos archivos del módulo `role-panel` (primer rol) y el manifiesto (`rolePanels`).
 *  - `src/App.tsx`: la ruta `/<rol con guiones>` bajo RequireRole, que arma appAssembler.js leyendo `rolePanels`.
 * El login (módulo de cuentas 2.2.0) lleva a la persona con ese rol a esa misma ruta.
 */
import { tableSchemas } from './publicFormGuard.js';
import { siteLangOf } from './routeLocale.js';
import { readModuleManifest, moduleHash, declaredRoutesOf } from './moduleMaterialize.js';
import { isMigrationPath } from './migrationPath.js';
import { labelOf, humanize, pascal } from './adminPanel.js';
import { assembleApp, roleSegment } from './appAssembler.js';
import { pkOf } from './roleSpec.js';
import { ensureAccessLinks } from './accessLinks.js';
import { MODULES } from '../services/modules/catalog.js';

export const ROLE_PANELS_PATH = 'src/modules/role-panel/roles.ts';
export const ROLE_PAGE_DIR = 'src/pages/roles/';
const MANIFEST = 'src/modules/manifest.json';
const ORDER_COLS = ['created_at', 'creado_en', 'fecha_creacion', 'inserted_at', 'fecha'];

function tableConfig(table, levels, actions, schemas, lang) {
  const cols = schemas.get(table).cols;
  const field = (name) => ({ name, label: labelOf(name, lang), type: cols.get(name)?.type ?? '' });
  const find = (tipo) => actions.find((a) => a.tipo === tipo);
  const crear = find('crear');
  const editar = find('editar_campos');
  const estado = find('cambiar_estado');
  return {
    table, title: humanize(table), key: pkOf(table, schemas)?.column ?? null,
    orderBy: ORDER_COLS.find((n) => cols.has(n)) ?? null,
    read: levels.includes('leer_todas') ? 'todas' : 'propias',
    // Lo que se ve: sin la llave, sin las columnas que llevan al usuario ni a otra tabla (uuid sin sentido para una persona).
    columns: [...cols].filter(([, c]) => !c.isPk && !c.refAuthUsers && !c.refTable).map(([n]) => field(n)),
    crear: crear ? crear.columnas.map(field) : null,
    editar: editar ? editar.columnas.map(field) : null,
    estado: estado ? { column: estado.columna, label: labelOf(estado.columna, lang), values: estado.valores } : null,
    borrar: Boolean(find('borrar')),
  };
}

/** roles.ts: los tipos que leen useRoleTable y RoleTable, y los paneles. */
export function rolesModuleSource(panels) {
  return `// Lo escribe Wyrd desde la especificación de cada rol y las migraciones. No se edita: se regenera.
export interface RoleField { name: string; label: string; type: string }
export interface RoleTableConfig {
  table: string;
  title: string;
  key: string | null;
  orderBy: string | null;
  read: 'todas' | 'propias';
  columns: RoleField[];
  crear: RoleField[] | null;
  editar: RoleField[] | null;
  estado: { column: string; label: string; values: string[] } | null;
  borrar: boolean;
}
export interface RolePanel { nombre: string; lang: 'es' | 'en'; tablas: Record<string, RoleTableConfig> }

export const ROLE_PANELS: Record<string, RolePanel> = ${JSON.stringify(panels, null, 2)};
`;
}

/** Los paneles que ya están escritos en roles.ts (para no perder los otros roles al agregar uno). */
export function readRolePanels(files) {
  const raw = files.get(ROLE_PANELS_PATH);
  const m = typeof raw === 'string' ? /export const ROLE_PANELS: Record<string, RolePanel> = ([\s\S]*);\s*$/.exec(raw) : null;
  if (!m) return {};
  try { const o = JSON.parse(m[1]); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}

export const rolePagePath = (rol) => `${ROLE_PAGE_DIR}${pascal(rol)}.tsx`;

export function rolePageSource(rol, nombre, lang) {
  const note = lang === 'en'
    ? `// Area of the role «${String(nombre).replace(/[\r\n]+/g, ' ')}» that Wyrd builds. Only its look can change; the data and the buttons come from the module.`
    : `// Zona del rol «${String(nombre).replace(/[\r\n]+/g, ' ')}» que arma Wyrd. Sólo cambia cómo se ve; los datos y los botones los trae el módulo.`;
  return `${note}
import { RolePanelPage } from '@/modules/role-panel/RoleTable';

export default function Zone${pascal(rol)}() {
  return <RolePanelPage rol="${rol}" />;
}
`;
}

export const MANIFEST_PATH = MANIFEST;

/**
 * Todo lo que hay que escribir para que el rol tenga su zona (se llama DESPUÉS de aplicar la migración del rol).
 * @param {any} spec especificación YA resuelta y validada (planRole)
 * @param {Map<string,string>} files el proyecto
 * @returns {{ writes: Map<string,string>, route: string, page: string } | { error: 'route_taken' | 'no_accounts' }}
 */
export function planRolePanel(spec, files) {
  const manifest = readModuleManifest(files, MANIFEST);
  if (!manifest?.modules?.accounts) return { error: 'no_accounts' };
  const schemas = tableSchemas([...files].filter(([p]) => isMigrationPath(p)));
  const { lang } = siteLangOf(files);
  const l = lang === 'en' ? 'en' : 'es';
  const panels = readRolePanels(files);
  panels[spec.rol] = {
    nombre: spec.nombre, lang: l,
    tablas: Object.fromEntries(Object.entries(spec.tablas).filter(([, levels]) => levels.length > 0)
      .map(([t, levels]) => [t, tableConfig(t, levels, spec.acciones?.[t] ?? [], schemas, l)])),
  };
  const page = rolePagePath(spec.rol);
  const writes = new Map([[ROLE_PANELS_PATH, rolesModuleSource(panels)]]);
  if (typeof files.get(page) !== 'string') writes.set(page, rolePageSource(spec.rol, spec.nombre, l));
  const modules = { ...manifest.modules };
  const mod = MODULES.find((m) => m.id === 'role-panel');
  if (!modules[mod.id]) {
    for (const f of mod.files) writes.set(f.path, f.content);
    modules[mod.id] = { version: mod.version, hash: moduleHash(mod) };
  }
  // La zona ya se crea: el rol deja de estar «pendiente» (rolesPending lo escribe roleRequest.js al proponer la migración).
  const { [spec.rol]: _done, ...stillPending } = manifest.rolesPending ?? {};
  const { rolesPending: _old, ...rest } = manifest;
  const next = {
    ...rest, modules, rolePanels: { ...(manifest.rolePanels ?? {}), [spec.rol]: { nombre: spec.nombre, page } },
    ...(Object.keys(stillPending).length > 0 ? { rolesPending: stillPending } : {}),
  };
  writes.set(MANIFEST, JSON.stringify(next, null, 2) + '\n');

  // App.tsx: lo arma el ensamblador; si la ruta del rol choca con una página del sitio, no entra (y se avisa).
  const merged = new Map([...files, ...writes]);
  const assembled = assembleApp(merged, { accounts: true, routes: declaredRoutesOf(next) });
  const route = '/' + roleSegment(spec.rol);
  if (!assembled.routes.some((r) => r.route === route && r.access === spec.rol)) return { error: 'route_taken' };
  writes.set('src/App.tsx', assembled.code);
  // Una persona con este rol entra por /login: el sitio necesita ese enlace en el menú (UN solo acceso, 2026-10-27).
  const access = ensureAccessLinks(new Map([...merged, ['src/App.tsx', assembled.code]]), { admin: false, cliente: false, roles: true });
  for (const [p, content] of access.files) writes.set(p, content);
  return { writes, route, page };
}
