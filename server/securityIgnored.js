// ---------------------------------------------------------------------------
// Hallazgos de seguridad ignorados (2026-10-14, Samuel, opción A).
//
// B8a (2026-11-26): la IA revisa tras «Revisar» (server/securityTriage.js) y
// cualquiera del equipo con acceso al proyecto puede marcar «Es a propósito».
//  - un AVISO intencional lo puede ignorar la IA sola (by: 'ai');
//  - un GRAVE sólo lo ignora una persona (by: 'user'), con su nota; los datos
//    personales abiertos entran aquí desde B8a (decisión 1-A de Samuel);
//  - hay tipos que NUNCA se ignoran (llaves en el navegador, roles escritos
//    desde el navegador, tabla sin protección).
// Lo ignorado se guarda en forge_projects.security_ignored (jsonb), deja de
// contar en el chequeo y en el bloqueo de Publicar, y el chat del sitio lo lee.
// ---------------------------------------------------------------------------

// Una sola lista para el navegador y el servidor.
export { NEVER_IGNORE, findingKey } from '../src/utils/securityFix.js';
import { NEVER_IGNORE, findingKey } from '../src/utils/securityFix.js';

/** Separa lo ignorado de lo que sigue contando. */
export function applyIgnored(findings, ignored) {
  const keys = new Set((ignored ?? []).map((i) => i.key));
  const active = [];
  const hidden = [];
  for (const f of findings ?? []) (keys.has(findingKey(f)) ? hidden : active).push(f);
  return { active, hidden };
}

/**
 * Valida una entrada nueva contra los hallazgos ACTUALES del proyecto.
 * @returns {{ entry?: object, error?: string }}
 */
export function buildIgnoreEntry(input, currentFindings, now = new Date()) {
  const finding = (currentFindings ?? []).find((f) => findingKey(f) === input?.key);
  if (!finding) return { error: 'not_found' };
  if (NEVER_IGNORE.includes(finding.kind)) return { error: 'never_ignore' };
  const by = input?.by === 'user' ? 'user' : 'ai';
  if (finding.severity === 'grave' && by !== 'user') return { error: 'grave_needs_user' };
  const reason = String(input?.reason ?? '').trim().slice(0, 600);
  if (!reason) return { error: 'missing_reason' };
  return {
    entry: {
      key: input.key,
      kind: finding.kind,
      severity: finding.severity,
      table: finding.table ?? null,
      policy: finding.policy ?? null,
      path: finding.path ?? null,
      // B8a: el título en Ignorados las nombra («datos personales de "x" (correo)»).
      columns: finding.columns ?? [],
      identifier: finding.identifier ?? null,
      reason,
      by,
      at: now.toISOString(),
    },
  };
}

/** Lista nueva tras añadir (reemplaza la misma llave) o quitar. */
export function withEntry(list, entry) {
  return [...(list ?? []).filter((i) => i.key !== entry.key), entry];
}
export function withoutKey(list, key) {
  return (list ?? []).filter((i) => i.key !== key);
}
