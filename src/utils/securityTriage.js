/**
 * Revisión previa de "Arreglar" en Seguridad (2026-10-14, Samuel, opción A).
 *
 * Antes de arreglar, la IA mira el proyecto y decide por cada hallazgo:
 *   - "fix": se arregla sin romper nada (lo normal);
 *   - "intentional": exponerlo es necesario para algo visible del sitio y no
 *     hay alternativa segura (p. ej. un catálogo público sin datos personales).
 * Las reglas FIJAS de este archivo mandan sobre la IA:
 *   - tipos que nunca se ignoran → siempre "fix";
 *   - un aviso intencional → se ignora solo, con su razón en llano;
 *   - un grave intencional → se PREGUNTA a la persona (nunca se ignora solo).
 * Sin modelo ni red aquí: el servicio (SecurityTriage.ts) hace la llamada.
 */

/** Igual que server/securityIgnored.js (una prueba vigila que no se separen). */
export const NEVER_IGNORE = Object.freeze(['client_secret', 'client_role_write', 'public_pii_read', 'auth_pii_read', 'rls_off']);

export function findingKey(f) {
  return [f?.kind ?? '', f?.table ?? '', f?.policy ?? '', f?.path ?? '', f?.identifier ?? ''].join('|');
}

const MAX_CONTEXT = 30000;
const MAX_FILE = 8000;

/**
 * Archivos que la IA necesita para juzgar: migraciones, el código que usa las
 * tablas señaladas y los archivos señalados. Con tope de tamaño.
 * @param {{ table?: string, path?: string }[]} findings
 * @param {Map<string, string>} files
 */
export function triageContextFiles(findings, files) {
  const tables = new Set(findings.map((f) => f.table).filter(Boolean));
  const paths = new Set(findings.map((f) => f.path).filter(Boolean));
  const picked = [];
  for (const [path, content] of files) {
    if (typeof content !== 'string') continue;
    const isMigration = /^supabase\/migrations\/.+\.sql$/.test(path);
    const usesTable = /^(src|supabase\/functions)\//.test(path) &&
      [...tables].some((t) => content.includes(`'${t}'`) || content.includes(`"${t}"`));
    if (isMigration || usesTable || paths.has(path)) picked.push([path, content]);
  }
  let total = 0;
  const out = [];
  for (const [path, content] of picked) {
    const body = content.length > MAX_FILE ? `${content.slice(0, MAX_FILE)}\n…(truncated)` : content;
    if (total + body.length > MAX_CONTEXT) break;
    total += body.length;
    out.push({ path, content: body });
  }
  return out;
}

export const TRIAGE_SYSTEM =
  'You are the security reviewer of a website builder. For each security finding decide ONE of:\n' +
  '- "fix": it can be fixed without breaking any feature the site shows (this is almost always the case: e.g. a ' +
  'client action like cancelling goes through a SECURITY DEFINER function instead of an UPDATE policy).\n' +
  '- "intentional": exposing it is REQUIRED by a visible feature of this site AND there is no secure alternative ' +
  '(e.g. a public product catalog without personal data). Never for personal data, secrets in the browser or roles.\n' +
  'Be strict: when in doubt, "fix". Write "reason" for a NON-TECHNICAL site owner, in the requested language, 1-2 ' +
  'short sentences, no jargon (no "RLS", "policy", "SQL"): what it means for their site and why. For "fix" also ' +
  'write "note": a short technical instruction for the developer AI (English) on how to fix it keeping the feature.\n' +
  'Answer ONLY a JSON array: [{"id": number, "decision": "fix" | "intentional", "reason": string, "note": string}].';

/** Mensaje de usuario para la revisión. */
export function buildTriageMessage(findings, files, describe, lang) {
  const list = findings.map((f, i) =>
    `${i}. [${f.severity}] ${describe(f)} — kind=${f.kind}` +
    `${f.table ? ` table=${f.table}` : ''}${f.policy ? ` policy="${f.policy}"` : ''}${f.path ? ` file=${f.path}` : ''}`
  ).join('\n');
  const ctx = triageContextFiles(findings, files)
    .map((f) => `===FILE: ${f.path}===\n${f.content}\n===END===`).join('\n\n');
  return `LANGUAGE for "reason": ${lang === 'en' ? 'English' : 'Spanish'}\n\nFINDINGS:\n${list}\n\nPROJECT FILES:\n${ctx}`;
}

/**
 * Lee la respuesta y aplica las reglas fijas.
 * Sin respuesta legible: todo a "fix" (como antes de esta revisión).
 * @returns {{ fix: { finding: object, note: string }[], ignore: { finding: object, reason: string }[], ask: { finding: object, reason: string }[] }}
 */
export function decideTriage(text, findings) {
  let parsed = [];
  try {
    const m = String(text ?? '').match(/\[[\s\S]*\]/);
    parsed = m ? JSON.parse(m[0]) : [];
  } catch {
    parsed = [];
  }
  const byId = new Map((Array.isArray(parsed) ? parsed : []).map((d) => [Number(d?.id), d]));
  const out = { fix: [], ignore: [], ask: [] };
  findings.forEach((finding, i) => {
    const d = byId.get(i);
    const reason = typeof d?.reason === 'string' ? d.reason.trim() : '';
    const intentional = d?.decision === 'intentional' && reason && !NEVER_IGNORE.includes(finding.kind);
    if (!intentional) out.fix.push({ finding, note: typeof d?.note === 'string' ? d.note.trim() : '' });
    else if (finding.severity === 'grave') out.ask.push({ finding, reason });
    else out.ignore.push({ finding, reason });
  });
  return out;
}
