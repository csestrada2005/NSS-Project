/**
 * missingModules — CUARTOS SIN CONSTRUIR: archivos que el código ya escrito por
 * este pedido importa y que no existen en el proyecto. Determinista, sin modelo,
 * sin red. Convierte cada uno en un step `create` para el Implementer.
 *
 * POR QUÉ EXISTE (2026-10-12, clínica dental ae73ed0b)
 * ---------------------------------------------------
 * El Architect planeó 8 pasos —el tope— y ninguna página: App.tsx importaba
 * 4 páginas e Index.tsx 5 secciones que ningún paso creaba. Sin [TRIMMED] en el
 * log: la IA obedeció el tope y dejó fuera lo que no cabía. Los 9 archivos los
 * "recreó" el Verifier, que no recibe patrones ni el contrato de site.ts, y el
 * sitio se cayó (siteInfo.address pintado como objeto).
 *
 * Aquí se mira el CÓDIGO REAL, no las frases del plan: lo que se importa y no
 * existe lo construye el Implementer, con los patrones de su ruta y site.ts,
 * igual que cualquier otro paso. El Verifier queda para errores de compilación.
 *
 * QUÉ CUENTA COMO FALTANTE
 * ------------------------
 *  - importadores: sólo archivos fuente que este pedido escribió (contenido
 *    distinto del mapa previo); un import roto que ya estaba no es de este pedido,
 *  - specifiers del proyecto ('@/', './', '../', 'src/') que no resuelven a nada,
 *  - y que NO existían antes del pedido: un archivo que el plan borró de más lo
 *    repone el Verifier byte a byte (deterministicRestore), sin generar nada,
 *  - sólo módulos de código (.ts/.tsx/.js/.jsx o sin extensión); CSS, imágenes
 *    y demás no se generan.
 *
 * Plain JS para que sea importable desde `node --test`. Tipado en missingModules.d.ts.
 */

import { candidatePathsFor } from './resolveModulePath.js';
import { extractSpecifiers, SOURCE_EXTENSIONS } from './importGraph.js';

/** Tope de vueltas: los archivos nuevos pueden importar otros que tampoco existen. */
export const MISSING_MODULES_MAX_ROUNDS = 3;

/** Tope de archivos generados por pedido, sumando todas las vueltas. */
export const MISSING_MODULES_MAX_FILES = 30;

function asMap(files) {
  if (files instanceof Map) return files;
  return new Map(Object.entries(files ?? {}));
}

const isSource = (path) =>
  typeof path === 'string' &&
  path.startsWith('src/') &&
  SOURCE_EXTENSIONS.some((e) => path.endsWith(e));

/**
 * Path a crear para un specifier que no resuelve. Con extensión de código se
 * respeta; sin extensión, .tsx para pantallas y componentes (carpetas de UI o
 * nombre en mayúscula) y .ts para lo demás (lib, hooks, data, utils).
 *
 * @param {string} spec
 * @param {string} importer
 * @returns {string|null}
 */
export function targetPathFor(spec, importer) {
  const candidates = candidatePathsFor(spec, importer);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) {
    return SOURCE_EXTENSIONS.some((e) => candidates[0].endsWith(e)) ? candidates[0] : null;
  }
  const base = candidates[0].replace(/\.tsx$/, '');
  if (!base.startsWith('src/')) return null;
  const name = base.slice(base.lastIndexOf('/') + 1);
  const isUi = /^src\/(pages|components|context|contexts|layouts?)\//.test(base) || /^[A-Z]/.test(name);
  return `${base}${isUi ? '.tsx' : '.ts'}`;
}

/**
 * La línea de import del specifier en el importador, en una sola línea.
 * @param {string} content
 * @param {string} spec
 * @returns {string}
 */
function importLineFor(content, spec) {
  const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:import|export)\\s+[^;]*?['"]${esc}['"]|import\\s*\\(\\s*['"]${esc}['"]\\s*\\)`);
  const m = content.match(re);
  return m ? m[0].replace(/\s+/g, ' ').trim() : '';
}

/** Nombres que el importador usa del módulo (default y named). */
function importedNames(line) {
  const m = line.match(/^import\s+(.+?)\s+from\s/);
  if (!m) return [];
  return m[1]
    .replace(/[{}]/g, ',')
    .split(',')
    .map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop().trim())
    .filter((s) => /^[A-Za-z_$][\w$]*$/.test(s) && s !== 'type' && s !== '*');
}

/** Hasta 3 líneas donde el importador usa esos nombres como JSX (props incluidas). */
function usageLines(content, names) {
  const out = [];
  for (const name of names) {
    const re = new RegExp(`<${name}[\\s/>][^\\n]*`, 'g');
    for (const m of content.matchAll(re)) {
      out.push(m[0].trim());
      if (out.length >= 3) return out;
    }
  }
  return out;
}

/** Texto plano, una línea, sin backticks: el contrato de las descripciones del plan. */
const plain = (s) => s.replace(/`/g, "'").replace(/\s+/g, ' ').trim();

/**
 * Archivos que el código de este pedido importa y no existen.
 *
 * @param {Map<string,string>|Record<string,string>} files     Mapa tras el Implementer.
 * @param {Map<string,string>|Record<string,string>} original  Mapa previo al pedido.
 * @returns {{ path: string, importer: string, spec: string, importLine: string, usage: string[] }[]}
 *   Ordenado por path, uno por archivo faltante (el primer importador encontrado).
 */
export function findMissingModules(files, original) {
  const map = asMap(files);
  const before = asMap(original);
  const found = new Map();

  for (const [importer, content] of map) {
    if (!isSource(importer) || typeof content !== 'string') continue;
    if (before.get(importer) === content) continue;
    for (const spec of extractSpecifiers(content)) {
      const candidates = candidatePathsFor(spec, importer);
      if (candidates.length === 0) continue;
      if (candidates.some((c) => map.has(c))) continue;
      if (candidates.some((c) => before.has(c))) continue; // lo repone el Verifier
      const path = targetPathFor(spec, importer);
      if (!path || found.has(path)) continue;
      const importLine = importLineFor(content, spec);
      found.set(path, {
        path,
        importer,
        spec,
        importLine,
        usage: usageLines(content, importedNames(importLine)),
      });
    }
  }

  return [...found.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Step `create` para un faltante. La descripción empieza por el nombre del
 * archivo (es lo que ve el usuario en la tarjeta) y lleva cómo lo importan y lo
 * usan, para que el export y las props encajen sin pasar por el Verifier.
 *
 * @param {{ path: string, importer: string, importLine: string, usage: string[] }} missing
 * @param {number} order
 */
export function stepForMissing(missing, order) {
  const name = missing.path.slice(missing.path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
  const isPage = missing.path.startsWith('src/pages/');
  const parts = [
    `${name} (${missing.path}): ${isPage ? 'page' : 'module'} that ${missing.importer} already imports but no step created.`,
    missing.importLine ? `It is imported exactly as: ${missing.importLine}.` : '',
    missing.usage.length > 0 ? `It is used as: ${missing.usage.join(' | ')}.` : '',
    'Export every imported name with the same shape (default vs named) and accept the props used there.',
    isPage ? 'End the file with export default ' + name + ';' : '',
    'Build the complete, real implementation the user asked for in this request, rendering any brand or contact fact with SiteFact from @/components/SiteFact (never invented, never a literal).',
  ];
  return {
    order,
    description: plain(parts.filter(Boolean).join(' ')),
    file_path: missing.path,
    action: 'create',
    requires_steps: [],
    summary: name,
  };
}

/**
 * Sufijo de telemetría para forge_intent_log, misma gramática que
 * [PLAN_REPAIRED:...] y [ORPHAN_CREATED:...].
 *
 * @param {Iterable<string>} paths
 * @returns {string} '' cuando no hubo nada que construir.
 */
export function missingBuiltTelemetry(paths) {
  const list = [...new Set([...(paths ?? [])].filter((p) => typeof p === 'string' && p.length > 0))].sort();
  return list.length > 0 ? ` [MISSING_BUILT:${list.join(',')}]` : '';
}
