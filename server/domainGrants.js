// ---------------------------------------------------------------------------
// domainGrants — qué dominio puede usar cada proyecto (F1 de dominios, 2026-10-25).
//
// La cuenta de Cloudflare de Nebu tiene los dominios de TODOS sus clientes. Un proyecto sólo puede conectar un dominio
// (o un subdominio suyo) si está asignado a ESE proyecto en `forge_domain_grants`:
//  - los de la cuenta los asigna Samuel con `scripts/domainAssign.mjs` (no hay pantalla de administración);
//  - un dominio que NO está en la cuenta (comprado en otro lado) se agrega como zona nueva y queda asignado al proyecto que
//    lo trajo, con los nameservers de Cloudflare para que el dueño los cambie.
// Un dominio de la cuenta sin asignar, o asignado a otro proyecto, se rechaza SIN escribir nada (ni en Cloudflare ni en la base),
// salvo que lo pida el equipo (admin/dev, 2026-11-30): entonces se asigna (o se mueve) a este proyecto.
// En F1 no se escribe ningún registro DNS del sitio: eso es F2 (con Vercel) y F3 (correo).
// El token nunca va en errores ni registros (sólo códigos HTTP / motivos).
// ---------------------------------------------------------------------------

const CF = 'https://api.cloudflare.com/client/v4';
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const DOMAIN_RE = new RegExp(`^(?=.{4,253}$)(?:${LABEL}\\.)+[a-z]{2,63}$`);

/** Dominio en minúsculas, sin esquema, ruta ni punto final; null si no es un dominio válido. */
export function normalizeDomain(raw) {
  const d = String(raw ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  return DOMAIN_RE.test(d) ? d : null;
}

/** El dominio y sus «padres» con 2+ etiquetas, del más largo al más corto: tienda.ana.com.mx → [tienda.ana.com.mx, ana.com.mx, com.mx]. */
export function suffixesOf(domain) {
  const parts = domain.split('.');
  return parts.slice(0, -1).map((_, i) => parts.slice(i).join('.'));
}

/** La asignación que cubre el dominio (el mismo o un padre), o null. */
export function grantCovering(grants, domain) {
  const own = new Set(suffixesOf(domain));
  return (grants ?? []).filter((g) => own.has(g.domain)).sort((a, b) => b.domain.length - a.domain.length)[0] ?? null;
}

/**
 * Qué hacer con un pedido de conectar (sin red). `zone` = la zona de la cuenta que cubre el dominio (o null).
 * @returns {{ kind: 'granted', zoneId: string|null, zoneName: string } | { kind: 'not_granted' } | { kind: 'external' }}
 */
export function decideConnect({ projectId, domain, grants, zone, team = false }) {
  const g = grantCovering(grants, domain);
  if (g) {
    const granted = { kind: 'granted', zoneId: g.zone_id ?? zone?.id ?? null, zoneName: g.domain };
    if (g.project_id === projectId) return granted;
    return team ? { ...granted, assign: true } : { kind: 'not_granted' };
  }
  // El equipo (admin/dev) conecta cualquier dominio de la cuenta sin el script: queda asignado a este proyecto.
  if (zone) return team ? { kind: 'granted', zoneId: zone.id, zoneName: zone.name, assign: true } : { kind: 'not_granted' };
  return { kind: 'external' };
}

async function call(fetchImpl, url, init) {
  const r = await fetchImpl(url, init);
  let body = null;
  try { body = await r.json(); } catch { /* sin cuerpo */ }
  return { ok: r.ok, status: r.status, body };
}
const cfHeaders = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

/** La zona de ESTA cuenta que cubre el dominio (la más específica), o null. */
export async function accountZoneFor({ token, accountId, domain, fetchImpl = fetch }) {
  for (const name of suffixesOf(domain)) {
    const r = await call(fetchImpl, `${CF}/zones?name=${encodeURIComponent(name)}&account.id=${encodeURIComponent(accountId)}`, { headers: cfHeaders(token) });
    if (!r.ok) throw new Error(`cloudflare zones ${r.status}`);
    const z = r.body?.result?.[0];
    if (z) return { id: z.id, name: z.name, status: z.status, nameServers: z.name_servers ?? [] };
  }
  return null;
}

/** Agrega un dominio de afuera como zona nueva de la cuenta (queda «pending» hasta que el dueño cambie los nameservers). */
export async function createZone({ token, accountId, name, fetchImpl = fetch }) {
  const r = await call(fetchImpl, `${CF}/zones`, { method: 'POST', headers: cfHeaders(token), body: JSON.stringify({ name, account: { id: accountId }, type: 'full' }) });
  if (!r.ok || !r.body?.result?.id) {
    const code = r.body?.errors?.[0]?.code;
    throw Object.assign(new Error(`cloudflare create zone ${r.status}${code ? ` (${code})` : ''}`), { code: 'ZONE_CREATE_FAILED' });
  }
  const z = r.body.result;
  return { id: z.id, name: z.name, status: z.status, nameServers: z.name_servers ?? [] };
}

/** Estado y nameservers de una zona (para mostrar a quien trajo su dominio). null si no se pudo leer. */
export async function zoneInfo({ token, zoneId, fetchImpl = fetch }) {
  try {
    const r = await call(fetchImpl, `${CF}/zones/${encodeURIComponent(zoneId)}`, { headers: cfHeaders(token) });
    const z = r.ok ? r.body?.result : null;
    return z ? { status: z.status, nameServers: z.name_servers ?? [] } : null;
  } catch { return null; }
}

/**
 * Conectar un dominio a un proyecto. Las lecturas y escrituras de la base llegan como funciones (el servidor pasa las de
 * Supabase; las pruebas, las suyas). Lanza Error con `code` (BAD_DOMAIN, NOT_GRANTED, ZONE_CREATE_FAILED) sin secretos.
 * La fila de `forge_domains` nace SIEMPRE «pending»: pasa a «active» cuando Vercel verifica el dominio (F2), no antes.
 * @returns {Promise<{ domain: string, status: 'pending', zone: { id: string|null, name: string }, nameServers?: string[], external: boolean }>}
 */
export async function connectDomain({ projectId, rawDomain, token, accountId, grantsFor, insertGrant, assignGrant, insertDomain, team = false, fetchImpl = fetch }) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) throw Object.assign(new Error('bad domain'), { code: 'BAD_DOMAIN' });
  const grants = await grantsFor(suffixesOf(domain));
  const zone = await accountZoneFor({ token, accountId, domain, fetchImpl });
  const decision = decideConnect({ projectId, domain, grants, zone, team });
  if (decision.kind === 'not_granted') throw Object.assign(new Error('not granted'), { code: 'NOT_GRANTED' });
  if (decision.kind === 'granted') {
    // assignGrant reemplaza la asignación del mismo dominio (si era de otro proyecto, pasa a este).
    if (decision.assign) await assignGrant({ domain: decision.zoneName, project_id: projectId, zone_id: decision.zoneId, source: 'assigned' });
    await insertDomain({ project_id: projectId, domain, status: 'pending' });
    return { domain, status: 'pending', zone: { id: decision.zoneId, name: decision.zoneName }, external: false };
  }
  // De afuera: la zona es el dominio principal (sin «www.»); queda asignada a este proyecto para que nadie más la tome.
  const created = await createZone({ token, accountId, name: domain.replace(/^www\./, ''), fetchImpl });
  await insertGrant({ domain: created.name, project_id: projectId, zone_id: created.id, source: 'external' });
  await insertDomain({ project_id: projectId, domain, status: 'pending' });
  return { domain, status: 'pending', zone: { id: created.id, name: created.name }, nameServers: created.nameServers, external: true };
}
