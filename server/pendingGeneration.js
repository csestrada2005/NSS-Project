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
  // Z7: los papeles de las imágenes del paso 2 se guardan CON la espera (antes iban en un PATCH aparte, que daba 409 porque la espera aún no existía).
  let uploads;
  if (body?.uploads !== undefined) {
    const built = buildUploads(body);
    if (built.error) return { error: built.error };
    uploads = built.uploads;
  }
  const pending = {
    status: PENDING_STATUS,
    prompt,
    hints: body.hints && typeof body.hints === 'object' ? body.hints : {},
    proposal: body.proposal,
    ...(uploads ? { uploads } : {}),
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

const ROLES = new Set(['hero', 'gallery', 'team', 'product', 'place', 'screenshot', 'logo', 'illustration']);
const MAX_UPLOADS = 60;

/**
 * Fotos del cliente subidas durante la pausa (2026-10-15): viven en la espera
 * para sobrevivir a cerrar la pestaña. Se validan antes de guardarlas.
 */
export function buildUploads(body) {
  const list = Array.isArray(body?.uploads) ? body.uploads : null;
  if (!list || list.length > MAX_UPLOADS) return { error: 'bad_uploads' };
  const uploads = [];
  for (const u of list) {
    if (!u || typeof u.assetId !== 'string' || !/^[\w-]{1,64}$/.test(u.assetId)) return { error: 'bad_uploads' };
    if (typeof u.url !== 'string' || !/^https:\/\/\S{1,600}$/.test(u.url)) return { error: 'bad_uploads' };
    const num = (n) => (Number.isInteger(n) && n > 0 && n < 100000 ? n : null);
    uploads.push({
      assetId: u.assetId,
      url: u.url,
      name: typeof u.name === 'string' ? u.name.slice(0, 120) : '',
      width: num(u.width),
      height: num(u.height),
      roles: Array.isArray(u.roles) ? [...new Set(u.roles.filter((r) => ROLES.has(r)))] : [],
      note: typeof u.note === 'string' ? u.note.slice(0, 300) : '',
      ...(typeof u.reading === 'string' && u.reading ? { reading: u.reading.slice(0, 600) } : {}),
    });
  }
  return { uploads };
}

// --- Reintento de la primera generación (2026-10-16) ------------------------
// Cuando la primera generación falla, la misma columna guarda el pedido para
// "Reintentar" (stage 'build': brief ya guardado en los archivos) o "Empezar de
// nuevo" (stage 'brief': falló antes de guardar el brief). La toma es atómica
// como la de la elección: de dos clics, sólo uno genera y cobra.
export const RETRY_STATUS = 'reintento_disponible';
export const RETRYING_STATUS = 'reintentando';
/** Un 'reintentando' más viejo que esto se considera abandonado (pestaña cerrada a mitad). */
export const RETRY_STALE_MS = 30 * 60_000;

/** La espera visible para retomar la elección: sólo 'esperando_eleccion'. */
export function waitingOnly(pending) {
  return pending?.status === PENDING_STATUS ? pending : null;
}

/** Valida el fallo que manda el navegador antes de guardarlo. */
export function buildFailedRetry(body, nowIso = new Date().toISOString()) {
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return { error: 'prompt_required' };
  const stage = body?.stage === 'brief' ? 'brief' : body?.stage === 'build' ? 'build' : null;
  if (!stage) return { error: 'stage_required' };
  const retry = {
    status: RETRY_STATUS,
    prompt,
    stage,
    reason: typeof body?.reason === 'string' ? body.reason.slice(0, 120) : '',
    hints: body?.hints && typeof body.hints === 'object' ? body.hints : {},
    failedAt: nowIso,
  };
  if (JSON.stringify(retry).length > MAX_BYTES) return { error: 'too_large' };
  return { retry };
}

/**
 * Toma atómica del reintento. `updateIf(next, expected)` → nº de filas
 * cambiadas por un UPDATE condicionado a `status = expected.status` (y, para un
 * 'reintentando' abandonado, también a su `claimedAt`).
 */
export async function claimRetry({ read, updateIf, now = () => Date.now() }) {
  const cur = await read();
  if (!cur.available) return { status: 'unavailable' };
  const p = cur.pending;
  const stale = p?.status === RETRYING_STATUS && p.claimedAt && now() - Date.parse(p.claimedAt) > RETRY_STALE_MS;
  if (!p || (p.status !== RETRY_STATUS && !stale)) return { status: 'taken' };
  const next = { ...p, status: RETRYING_STATUS, claimedAt: new Date(now()).toISOString() };
  const changed = await updateIf(next, { status: p.status, claimedAt: stale ? p.claimedAt : null });
  return changed === 1 ? { status: 'ok', pending: p } : { status: 'taken' };
}
