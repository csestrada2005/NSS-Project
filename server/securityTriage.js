// ---------------------------------------------------------------------------
// B8a (2026-11-26, Samuel): revisión con IA después de «Revisar» en Seguridad.
// Una llamada al modelo con los hallazgos, los archivos del sitio que los tocan
// y las notas ya guardadas. Las reglas FIJAS mandan sobre la IA:
//  - lo que NUNCA se ignora (NEVER_IGNORE) siempre queda como problema;
//  - un aviso intencional se ignora solo (by: 'ai') con su razón en llano;
//  - un grave intencional sólo se SUGIERE: una persona lo confirma.
// Sin modelo ni red aquí: la ruta (routes/proyectoSeguridad.js) hace la llamada.
// ---------------------------------------------------------------------------
import { NEVER_IGNORE } from './securityIgnored.js';

const MAX_CONTEXT = 30000;
const MAX_FILE = 8000;
const TEXT_FILE = /\.(html?|js|mjs|css|json|sql|ts)$/i;

/** Archivos del sitio que la IA necesita: los que nombran una tabla señalada y los archivos señalados. Con tope. */
export function triageContextFiles(findings, files) {
  const tables = [...new Set(findings.map((f) => f.table).filter(Boolean))];
  const paths = new Set(findings.map((f) => f.path).filter(Boolean));
  const out = [];
  let total = 0;
  for (const [path, content] of files) {
    if (typeof content !== 'string' || !TEXT_FILE.test(path)) continue;
    const usesTable = tables.some((t) => content.includes(`'${t}'`) || content.includes(`"${t}"`) || content.includes(`\`${t}\``));
    if (!usesTable && !paths.has(path)) continue;
    const body = content.length > MAX_FILE ? `${content.slice(0, MAX_FILE)}\n…(truncated)` : content;
    if (total + body.length > MAX_CONTEXT) break;
    total += body.length;
    out.push({ path, content: body });
  }
  return out;
}

export const TRIAGE_SYSTEM =
  'You are the security reviewer of a website editor. The site owner is NOT technical. For each security finding decide ONE of:\n' +
  '- "fix": it is a real problem, or nothing visible in the site needs it (when in doubt, "fix").\n' +
  '- "intentional": a VISIBLE feature of this site clearly needs it exactly like this (for example a public team page ' +
  'that shows each member\'s email, read from that table), or the owner\'s notes say it was chosen on purpose.\n' +
  'Never "intentional" for secret keys in the browser, roles written from the browser, or a table without protection.\n' +
  'Write "reason" for the owner, in the requested language, 1-2 short sentences, no jargon (no "RLS", "policy", "SQL"): ' +
  'for "intentional" say which part of the site needs it; for "fix" say what could go wrong.\n' +
  'Answer ONLY a JSON array: [{"id": number, "decision": "fix" | "intentional", "reason": string}].';

function describe(f) {
  return [
    `[${f.severity}] kind=${f.kind}`,
    f.table ? `table=${f.table}` : '',
    f.policy ? `policy="${f.policy}"` : '',
    f.cmd ? `action=${f.cmd}` : '',
    f.columns?.length ? `columns=${f.columns.join(',')}` : '',
    f.path ? `file=${f.path}` : '',
  ].filter(Boolean).join(' ');
}

/** Mensaje para el modelo: hallazgos numerados, notas del dueño y archivos que los tocan. */
export function buildTriageMessage(findings, files, notes, lang) {
  const list = findings.map((f, i) => `${i}. ${describe(f)}`).join('\n');
  const noteList = (notes ?? []).map((n) => `- ${[n.kind, n.table, n.path].filter(Boolean).join(' ')}: ${n.reason}`).join('\n');
  const ctx = triageContextFiles(findings, files).map((f) => `===FILE: ${f.path}===\n${f.content}\n===END===`).join('\n\n');
  return `LANGUAGE for "reason": ${lang === 'en' ? 'English' : 'Spanish'}\n\nFINDINGS:\n${list}\n\n` +
    `OWNER NOTES (things already marked as on purpose):\n${noteList || '(none)'}\n\nSITE FILES THAT USE THEM:\n${ctx || '(none)'}`;
}

/**
 * Lee la respuesta y aplica las reglas fijas. Sin respuesta legible: nada se ignora ni se sugiere.
 * @returns {{ ignore: { finding: object, reason: string }[], suggest: { finding: object, reason: string }[] }}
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
  const out = { ignore: [], suggest: [] };
  findings.forEach((finding, i) => {
    const d = byId.get(i);
    const reason = typeof d?.reason === 'string' ? d.reason.trim().slice(0, 600) : '';
    if (d?.decision !== 'intentional' || !reason || NEVER_IGNORE.includes(finding.kind)) return;
    (finding.severity === 'grave' ? out.suggest : out.ignore).push({ finding, reason });
  });
  return out;
}
