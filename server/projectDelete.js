/**
 * projectDelete — borrar un proyecto de Wyrd borra también su base de Supabase
 * (2026-10-12). Antes el dashboard borraba sólo la fila desde el navegador y la
 * base quedaba viva, cobrando, sin referencia para encontrarla.
 *
 * Orden: primero la base, después la fila. Si Supabase falla, la fila NO se
 * borra: un proyecto que sigue visible se puede reintentar; una base huérfana
 * no se ve y sigue cobrando.
 */

const MANAGEMENT_API_BASE = 'https://api.supabase.com/v1/projects';

/** Ref de un URL de Supabase ('https://<ref>.supabase.co'), o null. */
export function refFromSupabaseUrl(url) {
  const m = String(url ?? '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/i);
  return m ? m[1].toLowerCase() : null;
}

/**
 * @param {{
 *   ref: string | null,          // forge_projects.supabase_project_ref
 *   mainRef: string | null,      // ref de la base PRINCIPAL de Wyrd: jamás se borra
 *   token: string | undefined,   // SUPABASE_MANAGEMENT_TOKEN
 *   fetchImpl: typeof fetch,
 *   deleteRow: () => Promise<{ error?: unknown }>,
 * }} args
 * @returns {Promise<{ status: number, body: object }>}
 */
export async function deleteProjectWithDatabase({ ref, mainRef, token, fetchImpl, deleteRow }) {
  if (ref) {
    if (mainRef && ref.toLowerCase() === mainRef.toLowerCase()) {
      return { status: 409, body: { error: 'refuse_main_database' } };
    }
    if (!token) return { status: 503, body: { error: 'database_delete_not_configured' } };
    let resp;
    try {
      resp = await fetchImpl(`${MANAGEMENT_API_BASE}/${encodeURIComponent(ref)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      return { status: 502, body: { error: 'database_delete_failed' } };
    }
    // 404: la base ya no existe; no hay nada que siga cobrando.
    if (!resp.ok && resp.status !== 404) {
      return { status: 502, body: { error: 'database_delete_failed', upstream: resp.status } };
    }
  }

  const { error } = await deleteRow();
  if (error) return { status: 500, body: { error: 'project_delete_failed' } };
  return { status: 200, body: { deleted: true, databaseDeleted: Boolean(ref) } };
}
