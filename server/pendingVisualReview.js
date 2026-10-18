/**
 * Revisión visual en espera (2026-10-18, Samuel). Vive en
 * `forge_projects.pending_visual_review` (DB principal de Wyrd), no en la
 * memoria de la pestaña: sobrevive a cerrarla o a abrir el proyecto en otra
 * computadora. Dos tipos:
 *  - 'review': la generación terminó con la pestaña oculta; la revisión entera
 *    (medir y reparar) corre al volver, cobrada a la misma generación (intent).
 *  - 'repair': la reparación YA se pagó pero no se pudo comprobar; al volver se
 *    mide sin IA y se aplica sólo lo que pasa la comprobación.
 * Nunca guarda el código entero: sólo su huella (codeHash) y, en 'repair', los
 * archivos reparados. Sin la columna, el navegador sigue con la copia en memoria.
 */
const MAX_BYTES = 600_000;
const KINDS = ['review', 'repair'];
export const OUTCOMES = ['applied', 'not-better', 'code-changed', 'other-generation', 'taken-elsewhere', 'failed', 'still-pending', 'expired'];

const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null);
const validPast = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) && Date.parse(v) <= Date.now() + 60_000 ? new Date(Date.parse(v)).toISOString() : null);

/** Valida lo que manda el navegador antes de guardarlo. */
export function buildPendingVisual(body) {
  const id = str(body?.id, 80);
  const kind = KINDS.includes(body?.kind) ? body.kind : null;
  const codeHash = str(body?.codeHash, 80);
  if (!id || !kind || !codeHash) return { error: 'invalid' };
  const candidate = body.candidate && typeof body.candidate === 'object' && !Array.isArray(body.candidate)
    ? Object.fromEntries(Object.entries(body.candidate).filter(([p, c]) => typeof p === 'string' && p.startsWith('src/') && typeof c === 'string'))
    : null;
  if (kind === 'repair' && (!candidate || Object.keys(candidate).length === 0)) return { error: 'candidate_required' };
  const intent = body.intent && typeof body.intent === 'object' && typeof body.intent.id === 'string'
    ? { id: body.intent.id, ...(typeof body.intent.intentType === 'string' ? { intentType: body.intent.intentType } : {}) }
    : null;
  const pending = {
    id, kind, codeHash, intent,
    changedPaths: Array.isArray(body.changedPaths) ? body.changedPaths.filter((p) => typeof p === 'string').slice(0, 200) : [],
    designContext: str(body.designContext, 200_000) ?? '',
    blueprint: str(body.blueprint, 200_000) ?? '',
    lane: body.lane === 'edit' ? 'edit' : 'plan',
    ...(candidate ? { candidate } : {}),
    // Intentos interrumpidos (pestaña oculta) y fecha de ORIGEN: el tope (3 intentos
    // o 7 días) se cuenta desde la primera vez, no desde el último guardado.
    attempts: Number.isInteger(body.attempts) && body.attempts >= 0 ? Math.min(body.attempts, 20) : 0,
    createdAt: validPast(body.createdAt) ?? new Date().toISOString(),
  };
  if (JSON.stringify(pending).length > MAX_BYTES) return { error: 'too_large' };
  return { pending };
}

/** Línea de Render por cada desenlace (para saber cuánto se descarta y por qué). */
export function describeOutcome(projectId, kind, outcome, detail) {
  return `[visual-pending] ${projectId} · ${kind} · ${outcome}${detail ? ` · ${detail}` : ''}`;
}
