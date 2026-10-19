/**
 * moduleMaterialize — Wyrd instala los módulos de infraestructura (2026-10-20).
 * Sin modelo, sin red. Ver src/services/modules/catalog.js.
 *
 * El MANIFIESTO src/modules/manifest.json es la única fuente de qué
 * infraestructura instaló Wyrd. Su existencia marca además al proyecto como
 * "armado por Wyrd" (proyecto nuevo): sólo entonces Wyrd es dueño de App.tsx y
 * el candado deja de deducir "cuentas" de palabras sueltas en las migraciones.
 *
 *  - Sin manifiesto y sin `init`: no hace nada (proyectos viejos no se tocan).
 *  - `init`: el primer build crea el manifiesto (vacío si no hay nada que instalar).
 *  - Un módulo sólo se instala si su tipo está en `allowed` (el candado).
 *  - Instalado, sus archivos vuelven siempre a la versión oficial: lo que la IA
 *    o el usuario cambien en ellos se descarta.
 */

import { kitHash } from './kitMaterialize.js';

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

/** ¿Hay un módulo instalado de este tipo (según el manifiesto)? */
export function installedKinds(manifest, catalog) {
  const kinds = new Set();
  for (const m of catalog) if (manifest?.modules?.[m.id]) kinds.add(m.kind);
  return kinds;
}

const moduleHash = (m) => kitHash([...m.files.map((f) => f.content), ...m.sql.map((s) => s.content)].join('\u0000'));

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
      manifest.modules[m.id] = { version: m.version, hash: moduleHash(m) };
      installed.push(m.id);
      continue;
    }
    // Instalado: los archivos vuelven a la versión oficial.
    const upgrading = entry.version !== m.version;
    for (const f of m.files) {
      if (out.get(f.path) !== f.content) { out.set(f.path, f.content); (upgrading ? written : restored).push(f.path); }
    }
    // El SQL ya pudo aplicarse: no se vuelve a crear si falta, sólo se corrige si lo cambiaron.
    for (const s of m.sql) {
      const current = out.get(s.path);
      if (typeof current === 'string' && current !== s.content) { out.set(s.path, s.content); (upgrading ? written : restored).push(s.path); }
      // Un SQL nuevo (de una versión posterior a la instalada) sí se agrega.
      if (typeof current !== 'string' && newerThan(s.since, entry.version)) { out.set(s.path, s.content); written.push(s.path); }
    }
    if (upgrading) manifest.modules[m.id] = { version: m.version, hash: moduleHash(m) };
  }

  const serialized = JSON.stringify(manifest, null, 2) + '\n';
  const manifestChanged = files.get(manifestPath) !== serialized;
  if (manifestChanged) out.set(manifestPath, serialized);
  return { files: out, installed, restored, written, manifestChanged };
}
