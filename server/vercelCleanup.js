// Limpieza de proyectos de Vercel que Wyrd creó al publicar (nebu-<id>) — 2026-11-11, pedido de Samuel (todos los de prueba).
// Se corre a mano, donde ya están las llaves (Render → Shell): `node scripts/vercelCleanup.mjs`. Por defecto SOLO LISTA.
// Para borrar hay que repetir el comando con la frase exacta que el propio script imprime (incluye cuántos proyectos borraría).
//
// Qué NUNCA se borra:
//  - todo lo que no se llame nebu-<uuid completo> (la landing, el CRM u otros proyectos del equipo);
//  - los fixtures de regresión de CLAUDE.md (bf056358 es «intocable»);
//  - un proyecto con un dominio propio conectado (cualquier dominio que no termine en .vercel.app).

export const PROTECTED_PREFIXES = ['bf056358', '087ddaf3', 'ecd7929b', '510afe69'];
const NEBU_NAME = /^nebu-([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const expectedPhrase = (n) => `BORRAR ${n} PROYECTOS`;

const api = (path, { teamId, params = {} } = {}) => {
  const url = new URL(path, 'https://api.vercel.com');
  if (teamId) url.searchParams.set('teamId', teamId);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
  return url.toString();
};
const auth = (token) => ({ Authorization: `Bearer ${token}` });

/** Todos los proyectos del equipo cuyo nombre es nebu-<uuid>. Sigue la paginación de Vercel. */
export async function listWyrdProjects({ token, teamId, fetchImpl = fetch }) {
  const out = [];
  let from = null;
  for (let page = 0; page < 50; page++) {
    const res = await fetchImpl(api('/v9/projects', { teamId, params: { limit: 100, from } }), { headers: auth(token) });
    if (!res.ok) throw new Error(`Vercel respondió ${res.status} al listar proyectos`);
    const body = await res.json();
    for (const p of body.projects ?? []) if (NEBU_NAME.test(p.name)) out.push({ id: p.id, name: p.name, createdAt: p.createdAt ?? null, updatedAt: p.updatedAt ?? null });
    from = body.pagination?.next ?? null;
    if (!from) break;
  }
  return out;
}

/** Dominios conectados a un proyecto (nombres). */
export async function projectDomains({ token, teamId, fetchImpl = fetch }, id) {
  const res = await fetchImpl(api(`/v9/projects/${id}/domains`, { teamId, params: { limit: 100 } }), { headers: auth(token) });
  if (!res.ok) throw new Error(`Vercel respondió ${res.status} al leer los dominios de ${id}`);
  return ((await res.json()).domains ?? []).map((d) => String(d.name ?? '').toLowerCase());
}

/** { action: 'delete' | 'keep', reason } para un proyecto y sus dominios. */
export function classify(project, domains) {
  const short = NEBU_NAME.exec(project.name)?.[1];
  if (!short) return { action: 'keep', reason: 'no es un proyecto de Wyrd' };
  if (PROTECTED_PREFIXES.includes(short)) return { action: 'keep', reason: 'fixture protegido (CLAUDE.md)' };
  const custom = domains.filter((d) => d && !d.endsWith('.vercel.app'));
  if (custom.length > 0) return { action: 'keep', reason: `tiene dominio propio: ${custom.join(', ')}` };
  return { action: 'delete', reason: 'sin dominio propio' };
}

/**
 * @param {{ token: string, teamId?: string, fetchImpl?: typeof fetch, confirm?: string, log?: (l: string) => void }} a
 * @returns {Promise<{ listed: number, deletable: number, deleted: string[], failed: string[], blocked: string|null }>}
 */
export async function runCleanup({ token, teamId, fetchImpl = fetch, confirm, log = console.log }) {
  const ctx = { token, teamId, fetchImpl };
  const projects = await listWyrdProjects(ctx);
  const rows = [];
  for (const p of projects) rows.push({ ...p, ...classify(p, await projectDomains(ctx, p.id)) });
  const todo = rows.filter((r) => r.action === 'delete');

  log(`Proyectos de Wyrd en Vercel: ${rows.length} · se borrarían: ${todo.length} · se conservan: ${rows.length - todo.length}`);
  for (const r of rows) log(`  ${r.action === 'delete' ? 'BORRAR ' : 'CONSERVAR'}  ${r.name}  (${r.reason})  creado ${r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '?'}`);

  const phrase = expectedPhrase(todo.length);
  if (todo.length === 0) { log('Nada que borrar.'); return { listed: rows.length, deletable: 0, deleted: [], failed: [], blocked: null }; }
  if (confirm !== phrase) {
    const blocked = confirm == null ? 'sin frase' : 'frase distinta';
    log(confirm == null
      ? `\nNo se borró nada (solo lista). Para borrar estos ${todo.length}, repite el comando con:\n  --confirm "${phrase}"`
      : `\nLa frase no coincide con "${phrase}". No se borró nada.`);
    return { listed: rows.length, deletable: todo.length, deleted: [], failed: [], blocked };
  }

  const deleted = [];
  const failed = [];
  for (const r of todo) {
    const res = await fetchImpl(api(`/v9/projects/${r.id}`, { teamId }), { method: 'DELETE', headers: auth(token) });
    if (res.ok) { deleted.push(r.name); log(`  borrado ${r.name}`); } else { failed.push(r.name); log(`  FALLÓ ${r.name} (Vercel respondió ${res.status})`); }
  }
  log(`\nListo: ${deleted.length} borrados, ${failed.length} fallaron.`);
  return { listed: rows.length, deletable: todo.length, deleted, failed, blocked: null };
}
