/**
 * moduleMaterialize — Wyrd instala los módulos de infraestructura (2026-10-20).
 * Sin modelo, sin red. Ver src/services/modules/catalog.js.
 *
 * El MANIFIESTO src/modules/manifest.json es la única fuente de qué
 * infraestructura instaló Wyrd. Su existencia marca además al proyecto como
 * "armado por Wyrd" (proyecto nuevo): sólo entonces Wyrd es dueño de App.tsx y
 * el candado deja de deducir "cuentas" de palabras sueltas en las migraciones.
 *
 * Cada módulo tiene DOS estados (2026-10-20, tras el check de Samuel):
 *  - código instalado (está en el manifiesto), y
 *  - SQL aplicado (`sql: 'applied'`). Mientras el SQL sea `'pending'` el módulo
 *    está instalado pero NO existe en la base: el candado no lo cuenta como
 *    infraestructura existente y el chat avisa que falta aplicar la migración.
 *    Si el SQL pendiente falta como archivo, Wyrd lo vuelve a poner.
 * Además guarda `routes`: la ruta que declaró el plan para cada página.
 *
 *  - Sin manifiesto y sin `init`: no hace nada (proyectos viejos no se tocan).
 *  - `init`: el primer build crea el manifiesto (vacío si no hay nada que instalar).
 *  - Un módulo sólo se instala si su tipo está en `allowed` (el candado).
 *  - Instalado, sus archivos vuelven siempre a la versión oficial: lo que la IA
 *    o el usuario cambien en ellos se descarta.
 */

import { kitHash } from './kitMaterialize.js';

/**
 * Marca (junto con 'auth', en el conjunto de infraestructura permitida) de la modalidad SOLO-ADMIN del módulo de cuentas
 * (2026-10-22, diseño «Formularios, cuentas…»): la señal «guardar datos» autoriza el módulo para que el dueño vea lo que
 * llega, y NADA más (ni panel de cliente ni registro público). Con una señal explícita de cuentas, la modalidad es «clientes».
 */
export const ADMIN_ONLY = 'auth:admin-only';

const emptyManifest = () => ({ version: 1, modules: {} });

/** ¿La versión a es posterior a b? ("1.2.0" > "1.1.9") */
function newerThan(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  for (let i = 0; i < 3; i += 1) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** Lee el manifiesto; null si falta o está roto. */
export function readModuleManifest(files, manifestPath) {
  const raw = files?.get?.(manifestPath);
  if (typeof raw !== 'string') return null;
  try {
    const m = JSON.parse(raw);
    return m && typeof m === 'object' && m.modules && typeof m.modules === 'object' ? m : null;
  } catch {
    return null;
  }
}

/**
 * Tipos de infraestructura que el manifiesto da por instalados.
 * Por defecto sólo cuentan los que YA tienen su SQL aplicado (o no traen SQL);
 * con `includePending` también los que esperan la migración (para cablear rutas).
 */
export function installedKinds(manifest, catalog, { includePending = false } = {}) {
  const kinds = new Set();
  for (const m of catalog) {
    const entry = manifest?.modules?.[m.id];
    if (!entry) continue;
    if (includePending || entry.sql !== 'pending') kinds.add(m.kind);
  }
  return kinds;
}

/** Módulos instalados cuyo SQL todavía no se aplicó. */
export function pendingModules(manifest, catalog) {
  return catalog.filter((m) => manifest?.modules?.[m.id]?.sql === 'pending');
}

/** Modalidad del módulo de cuentas: sólo las cuentas la tienen. */
const modeOf = (m, allowed) => (m.kind === 'auth' ? { mode: allowed?.has(ADMIN_ONLY) ? 'admin' : 'clientes' } : {});

/**
 * Permisos para una edición que NO pasa por la lectura del pedido (edición rápida): conservan la modalidad
 * ya instalada. Con un Set vacío, materializeModules sube un sitio solo-admin a «clientes» (2026-10-25).
 * @param {Map<string,string>} files
 * @param {string} manifestPath
 * @returns {Set<string>}
 */
export function allowedKeepingMode(files, manifestPath) {
  return readModuleManifest(files, manifestPath)?.modules?.accounts?.mode === 'admin' ? new Set(['auth', ADMIN_ONLY]) : new Set();
}

export const moduleHash = (m) => kitHash([...m.files.map((f) => f.content), ...m.sql.map((s) => s.content)].join('\u0000'));

/** Módulos que esta llamada instalaría (para saber, antes de construir, si hará falta la base). */
export function modulesToInstall(files, catalog, manifestPath, { allowed, init }) {
  const manifest = readModuleManifest(files, manifestPath);
  if (!manifest && !init) return [];
  return catalog.filter((m) => !manifest?.modules?.[m.id] && allowed?.has(m.kind));
}

/**
 * @param {Map<string,string>} files   archivos actuales (ya con lo que escribió la IA)
 * @param {Array} catalog
 * @param {string} manifestPath
 * @param {{ allowed: Set<string>, init?: boolean }} opts
 * @returns {{ files: Map<string,string>, installed: string[], restored: string[], written: string[], manifestChanged: boolean }}
 */
export function materializeModules(files, catalog, manifestPath, { allowed, init = false }) {
  const before = readModuleManifest(files, manifestPath);
  if (!before && !init) return { files, installed: [], restored: [], written: [], manifestChanged: false };

  const out = new Map(files);
  const manifest = before ? JSON.parse(JSON.stringify(before)) : emptyManifest();
  const installed = [];
  const restored = [];
  const written = [];

  for (const m of catalog) {
    const entry = manifest.modules[m.id];
    if (!entry) {
      if (!allowed?.has(m.kind)) continue; // nunca por omisión
      for (const f of m.files) { out.set(f.path, f.content); written.push(f.path); }
      for (const s of m.sql) { out.set(s.path, s.content); written.push(s.path); }
      manifest.modules[m.id] = { version: m.version, hash: moduleHash(m), ...(m.sql.length > 0 ? { sql: 'pending' } : {}), ...modeOf(m, allowed) };
      installed.push(m.id);
      continue;
    }
    // Paso de solo-admin a «clientes» (señal explícita de cuentas): queda en el manifiesto, y al publicar se reactiva el registro.
    if (entry.mode === 'admin' && m.kind === 'auth' && !allowed?.has(ADMIN_ONLY)) entry.mode = 'clientes';
    // Instalado: los archivos vuelven a la versión oficial.
    const upgrading = entry.version !== m.version;
    for (const f of m.files) {
      if (out.get(f.path) !== f.content) { out.set(f.path, f.content); (upgrading ? written : restored).push(f.path); }
    }
    for (const s of m.sql) {
      const current = out.get(s.path);
      if (typeof current === 'string' && current !== s.content) { out.set(s.path, s.content); (upgrading ? written : restored).push(s.path); }
      // Falta el archivo: si su SQL sigue pendiente, o es de una versión posterior a la instalada, se vuelve a poner.
      if (typeof current !== 'string' && (entry.sql === 'pending' || newerThan(s.since, entry.version))) {
        out.set(s.path, s.content);
        written.push(s.path);
      }
    }
    if (upgrading) {
      const hasNewSql = m.sql.some((s) => newerThan(s.since, entry.version));
      manifest.modules[m.id] = { version: m.version, hash: moduleHash(m), ...(m.sql.length > 0 ? { sql: hasNewSql ? 'pending' : entry.sql ?? 'applied' } : {}) };
    }
  }

  const serialized = JSON.stringify(manifest, null, 2) + '\n';
  const manifestChanged = files.get(manifestPath) !== serialized;
  if (manifestChanged) out.set(manifestPath, serialized);
  return { files: out, installed, restored, written, manifestChanged };
}

/**
 * Marca como aplicado el SQL de los módulos cuyas migraciones se acaban de aplicar.
 * @param {string | undefined} manifestText contenido actual del manifiesto
 * @param {Iterable<string>} appliedPaths rutas de migración aplicadas con éxito
 * @returns {string | null} manifiesto nuevo, o null si no cambia nada
 */
export function markSqlApplied(manifestText, appliedPaths, catalog) {
  let manifest;
  try { manifest = JSON.parse(manifestText ?? ''); } catch { return null; }
  if (!manifest?.modules || typeof manifest.modules !== 'object') return null;
  const applied = new Set(appliedPaths ?? []);
  let changed = false;
  for (const m of catalog) {
    const entry = manifest.modules[m.id];
    // El SQL del módulo está aplicado cuando TODAS sus migraciones están en la lista de aplicadas.
    if (entry?.sql === 'pending' && m.sql.length > 0 && m.sql.every((s) => applied.has(s.path))) {
      manifest.modules[m.id] = { ...entry, sql: 'applied' };
      changed = true;
    }
  }
  return changed ? JSON.stringify(manifest, null, 2) + '\n' : null;
}

/** Rutas que el plan declaró para cada página: { 'src/pages/X.tsx': '/x' }. */
export function declaredRoutesOf(manifest) {
  const r = manifest?.routes;
  return r && typeof r === 'object' ? { ...r } : {};
}

/** Manifiesto (texto) con las rutas declaradas guardadas; null si no cambia. */
export function withDeclaredRoutes(manifestText, routes) {
  let manifest;
  try { manifest = JSON.parse(manifestText ?? ''); } catch { return null; }
  if (!manifest?.modules) return null;
  const sorted = Object.fromEntries(Object.entries(routes ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  if (JSON.stringify(manifest.routes ?? {}) === JSON.stringify(sorted)) return null;
  if (Object.keys(sorted).length === 0) delete manifest.routes; else manifest.routes = sorted;
  return JSON.stringify(manifest, null, 2) + '\n';
}

/**
 * Reintentar el SQL de un módulo (2026-10-21, B5): rutas de las migraciones de módulo que siguen pendientes
 * en el manifiesto, cuyo archivo existe, que el chat YA propuso y no se aplicaron (falló, se descartó o la reemplazó
 * otra propuesta) y que hoy no son una propuesta ejecutable. Una migración que nunca se propuso, o que se puede
 * aplicar ahora mismo, no es un "reintento".
 * @param {object | null} manifest
 * @param {Array<{ id: string, sql: { path: string }[] }>} catalog
 * @param {Map<string, string>} files
 * @param {{ executable?: string[] | null, unapplied?: string[] | null }} chat paths del chat (ver migrationContext)
 * @returns {string[]}
 */
export function moduleSqlRetryPaths(manifest, catalog, files, { executable = null, unapplied = null } = {}) {
  const paths = pendingModules(manifest, catalog).flatMap((m) => m.sql.map((s) => s.path));
  const tried = new Set(unapplied ?? []);
  const live = new Set(executable ?? []);
  return paths.filter((p) => typeof files.get(p) === 'string' && tried.has(p) && !live.has(p));
}
