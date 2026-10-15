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

const ROLES = new Set(['hero', 'gallery', 'team', 'product', 'place', 'screenshot', 'logo']);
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
