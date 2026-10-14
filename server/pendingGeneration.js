/**
 * Generación en espera de que el usuario elija la dirección de arte
 * (2026-10-14, bloque 2b). Vive en `forge_projects.pending_generation` (DB
 * principal de Wyrd), NO en los archivos del sitio: el planificador, el build
 * y la exportación nunca la ven.
 *
 * Estado explícito: `{ status: 'esperando_eleccion', prompt, hints, proposal,
 * createdAt }`. La toma es atómica: sólo un UPDATE condicionado a que siga
 * "esperando_eleccion" gana; la otra pestaña recibe `taken` (no genera ni cobra).
 */
export const PENDING_STATUS = 'esperando_eleccion';
export const CLAIMED_STATUS = 'elegida';
const MAX_BYTES = 200_000;

/** Valida lo que manda el navegador antes de guardarlo. */
export function buildPending(body) {
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return { error: 'prompt_required' };
  if (!body?.proposal || typeof body.proposal !== 'object' || !Array.isArray(body.proposal.options)) {
    return { error: 'proposal_required' };
  }
  const pending = {
    status: PENDING_STATUS,
    prompt,
    hints: body.hints && typeof body.hints === 'object' ? body.hints : {},
    proposal: body.proposal,
    createdAt: new Date().toISOString(),
  };
  if (JSON.stringify(pending).length > MAX_BYTES) return { error: 'too_large' };
  return { pending };
}

/**
 * Toma atómica. `read()` → `{ available, pending }`; `updateIfWaiting(next)`
 * → nº de filas cambiadas por un UPDATE con `status = esperando_eleccion` en
 * el WHERE (Postgres lo vuelve a evaluar con la fila bloqueada: de dos
 * pestañas a la vez, sólo una cambia 1 fila).
 */
export async function claimPending({ read, updateIfWaiting }) {
  const cur = await read();
  if (!cur.available) return { status: 'unavailable' };
  if (!cur.pending || cur.pending.status !== PENDING_STATUS) return { status: 'taken' };
  const next = { ...cur.pending, status: CLAIMED_STATUS, claimedAt: new Date().toISOString() };
  const changed = await updateIfWaiting(next);
  return changed === 1 ? { status: 'ok', pending: cur.pending } : { status: 'taken' };
}
