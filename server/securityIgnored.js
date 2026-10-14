// ---------------------------------------------------------------------------
// Hallazgos de seguridad ignorados (2026-10-14, Samuel, opción A).
//
// El usuario no técnico no decide qué ignorar: lo decide la IA al pulsar
// "Arreglar" (src/services/SecurityTriage.ts) y lo explica en llano. Reglas:
//  - un AVISO intencional lo puede ignorar la IA sola (by: 'ai');
//  - un GRAVE sólo lo ignora una persona (by: 'user'), tras leer la explicación;
//  - hay tipos que NUNCA se ignoran (datos personales abiertos, llaves en el
//    navegador, roles escritos desde el navegador, tabla sin RLS).
// Lo ignorado se guarda en forge_projects.security_ignored (jsonb) y deja de
// contar en el chequeo y en el bloqueo de Publicar.
// ---------------------------------------------------------------------------

export const NEVER_IGNORE = Object.freeze(['client_secret', 'client_role_write', 'public_pii_read', 'auth_pii_read', 'rls_off']);

/** Identidad estable de un hallazgo: tipo + tabla + política + archivo. */
export function findingKey(f) {
  return [f?.kind ?? '', f?.table ?? '', f?.policy ?? '', f?.path ?? '', f?.identifier ?? ''].join('|');
}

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
