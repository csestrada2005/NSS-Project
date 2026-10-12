// ---------------------------------------------------------------------------
// La base del proyecto "se termina sola" (2026-10-13).
//
// Antes, crear la base era UNA llamada larga: pedir el proyecto a Supabase,
// esperar 3 min a que estuviera listo, sacar llaves, instalar el contrato y
// sólo AL FINAL guardar la dirección. Si algo se cortaba a la mitad (Supabase
// lento, Render reiniciándose), la base quedaba viva en Supabase, cobrando, y
// Wyrd no sabía que existía.
//
// Ahora es un recibo: la dirección se guarda en cuanto Supabase acepta crear
// la base, y cada paso mira si ya está hecho antes de hacerlo. Correrlo dos
// veces no hace daño; correrlo después de un corte termina lo que faltaba.
//
//   1. ¿Hay ref?            no → crear y GUARDAR YA (ref + url).
//   2. ¿Hay llaves?         no → esperar ACTIVE_HEALTHY, sacarlas, guardarlas.
//   3. ¿Responde el contrato? no → instalarlo (con reintentos).
// ---------------------------------------------------------------------------

/**
 * @typedef {{ ref: string|null, url: string|null, anonKey: string|null, serviceKeyEnc: string|null }} DbRow
 * @typedef {{
 *   createProject: () => Promise<{ ok: true, ref: string } | { ok: false, error: string }>,
 *   getStatus: (ref: string) => Promise<string|null>,
 *   getKeys: (ref: string) => Promise<{ anon: string, service: string }>,
 *   save: (patch: object) => Promise<void>,
 *   probeContract: (url: string, serviceKeyEnc: string) => Promise<boolean>,
 *   bootstrap: (ref: string) => Promise<{ attempts: number }>,
 *   sleep?: (ms: number) => Promise<void>,
 *   log?: (msg: string) => void,
 *   encrypt: (plain: string) => string,
 * }} EnsureDeps
 */

/**
 * @param {DbRow} row  estado actual guardado en forge_projects
 * @param {EnsureDeps} deps
 * @param {{ create?: boolean, maxPolls?: number, pollMs?: number }} [opts]
 *   create:false = sólo terminar una base que ya existe (Reparar, Aplicar).
 * @returns {Promise<
 *   | { state: 'ready', ref: string, url: string, anonKey: string, created: boolean, contract: 'present'|'installed', attempts?: number }
 *   | { state: 'preparing', ref: string }
 *   | { state: 'none' }
 *   | { state: 'failed', status: number, error: string, ref?: string }>}
 */
export async function ensureProjectDb(row, deps, opts = {}) {
  const { create = true, maxPolls = 30, pollMs = 10000 } = opts;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const log = deps.log ?? (() => {});
  let { ref, url, anonKey, serviceKeyEnc } = row;
  let created = false;

  // 1. Pedir la base y apuntar la dirección EN EL ACTO.
  if (!ref) {
    if (!create) return { state: 'none' };
    const result = await deps.createProject();
    if (!result.ok) return { state: 'failed', status: 502, error: result.error };
    ref = result.ref;
    url = `https://${ref}.supabase.co`;
    created = true;
    await deps.save({ supabase_project_ref: ref, supabase_project_url: url });
    log(`[DB Ensure] ${ref} creada y apuntada`);
  }

  // 2. Llaves: sólo existen cuando Supabase termina de levantar la base.
  if (!serviceKeyEnc || !anonKey) {
    let status = await deps.getStatus(ref);
    for (let i = 0; i < maxPolls && status !== 'ACTIVE_HEALTHY'; i += 1) {
      await sleep(pollMs);
      status = await deps.getStatus(ref);
    }
    // No es un fallo: la dirección ya está guardada y la próxima vez sigue.
    if (status !== 'ACTIVE_HEALTHY') return { state: 'preparing', ref };
    const keys = await deps.getKeys(ref);
    if (!keys.anon || !keys.service) return { state: 'failed', status: 502, error: 'missing_api_keys', ref };
    anonKey = keys.anon;
    serviceKeyEnc = deps.encrypt(keys.service);
    url = url ?? `https://${ref}.supabase.co`;
    await deps.save({ supabase_project_url: url, supabase_anon_key: anonKey, supabase_service_role_key_enc: serviceKeyEnc });
    log(`[DB Ensure] ${ref} llaves guardadas`);
  }

  // 3. Contrato: si ya responde, no se toca.
  if (await deps.probeContract(url, serviceKeyEnc)) {
    return { state: 'ready', ref, url, anonKey, created, contract: 'present' };
  }
  try {
    const { attempts } = await deps.bootstrap(ref);
    return { state: 'ready', ref, url, anonKey, created, contract: 'installed', attempts };
  } catch (err) {
    return { state: 'failed', status: 502, error: `bootstrap_failed: ${err.message}`, ref };
  }
}

/**
 * Bases `nebu-…` de la organización que ningún proyecto de Wyrd reclama.
 * Sólo se listan: borrarlas es decisión humana, en Supabase.
 * @param {{ id: string, name: string, organization_id?: string, status?: string, created_at?: string }[]} supabaseProjects
 * @param {Iterable<string>} knownRefs  refs guardados en forge_projects
 * @param {{ orgId?: string|null, mainRef?: string|null }} [opts]
 */
export function findOrphanDatabases(supabaseProjects, knownRefs, opts = {}) {
  const known = new Set(knownRefs);
  return supabaseProjects
    .filter((p) => typeof p?.name === 'string' && p.name.startsWith('nebu-'))
    .filter((p) => !opts.orgId || p.organization_id === opts.orgId)
    .filter((p) => p.id !== opts.mainRef && !known.has(p.id))
    .map((p) => ({ ref: p.id, name: p.name, status: p.status ?? null, createdAt: p.created_at ?? null }));
}
