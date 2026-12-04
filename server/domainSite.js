// ---------------------------------------------------------------------------
// domainSite — que lo PUBLICADO se vea bajo el dominio del cliente y no bajo el de Vercel (F2, 2026-10-25).
//
// Vercel sólo despliega. Wyrd registra el dominio en el proyecto de Vercel y escribe en la zona de Cloudflare los registros que
// Vercel necesita, SIN proxy («sólo DNS»: Vercel lo pide para emitir su certificado).
// Reglas (Samuel):
//  - la dirección principal es la raíz (cuatre.net); `www` entra a Vercel con redirección 308 a la raíz; un subdominio va solo;
//  - Wyrd sólo escribe los registros que necesita el sitio y los marca con un comentario («wyrd:site» / «wyrd:email»);
//    NUNCA pisa ni borra un registro que no creó él: si ya hay uno distinto en el mismo nombre, no escribe NADA y lo dice;
//  - antes de escribir se revisan los choques de todos los registros; si algo falla a medias se deshace lo que Wyrd alcanzó a hacer;
//  - «activo» = Vercel dice `verified` (no sólo que el nombre resuelva).
// Los tokens nunca van en errores ni registros.
// ---------------------------------------------------------------------------

const CF = 'https://api.cloudflare.com/client/v4';
export const SITE_TAG = 'wyrd:site';
export const EMAIL_TAG = 'wyrd:email';
const FALLBACK = { ipv4: '76.76.21.21', cname: 'cname.vercel-dns.com' };

const err = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
async function call(fetchImpl, url, init) {
  const r = await fetchImpl(url, init);
  let body = null;
  try { body = await r.json(); } catch { /* sin cuerpo */ }
  return { ok: r.ok, status: r.status, body };
}
const cfh = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

/** Qué se conecta: la dirección principal, si lleva `www` aparte, y los registros que hacen falta (sin contenido todavía). */
export function siteTargets(domain, zoneName) {
  if (domain === zoneName || domain === `www.${zoneName}`) {
    return { primary: zoneName, www: `www.${zoneName}`, records: [{ type: 'A', fqdn: zoneName }, { type: 'CNAME', fqdn: `www.${zoneName}` }] };
  }
  return { primary: domain, www: null, records: [{ type: 'CNAME', fqdn: domain }] };
}

// --- Vercel -----------------------------------------------------------------------------------------------------------------
const vurl = (path, teamId) => {
  const u = new URL(path, 'https://api.vercel.com');
  if (teamId) u.searchParams.set('teamId', teamId);
  return u.toString();
};
const vh = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
const proj = (v) => encodeURIComponent(v.projectName);

/** Valores que Vercel pide hoy para este dominio (con respaldo a los de siempre si no se pueden leer). */
export async function vercelTargets({ v, domain, fetchImpl = fetch }) {
  try {
    const r = await call(fetchImpl, vurl(`/v6/domains/${encodeURIComponent(domain)}/config`, v.teamId), { headers: vh(v.token) });
    const ip = r.body?.recommendedIPv4?.[0]?.value?.[0];
    const cn = r.body?.recommendedCNAME?.[0]?.value;
    return { ipv4: typeof ip === 'string' && ip ? ip : FALLBACK.ipv4, cname: typeof cn === 'string' && cn ? cn.replace(/\.$/, '') : FALLBACK.cname };
  } catch { return { ...FALLBACK }; }
}

/** Agrega un dominio al proyecto (idempotente: si ya estaba en ESTE proyecto, lo lee). */
export async function addVercelDomain({ v, domain, redirectTo, fetchImpl = fetch }) {
  const body = { name: domain, ...(redirectTo ? { redirect: redirectTo, redirectStatusCode: 308 } : {}) };
  const r = await call(fetchImpl, vurl(`/v10/projects/${proj(v)}/domains`, v.teamId), { method: 'POST', headers: vh(v.token), body: JSON.stringify(body) });
  if (r.ok) return { added: true, verified: Boolean(r.body?.verified), verification: r.body?.verification ?? [] };
  const code = r.body?.error?.code;
  if (r.status === 409 && (code === 'domain_already_in_use' || code === 'domain_already_exists') ) {
    const got = await vercelDomainStatus({ v, domain, fetchImpl });
    if (got) return { added: false, ...got };
  }
  throw err('VERCEL_ADD_FAILED', `vercel add domain ${r.status}${code ? ` (${code})` : ''}`, { vercelCode: code ?? null });
}

/** Estado del dominio en el proyecto: { verified, verification } o null si no está. */
export async function vercelDomainStatus({ v, domain, fetchImpl = fetch }) {
  const r = await call(fetchImpl, vurl(`/v9/projects/${proj(v)}/domains/${encodeURIComponent(domain)}`, v.teamId), { headers: vh(v.token) });
  if (r.status === 404) return null;
  if (!r.ok) throw err('VERCEL_READ_FAILED', `vercel read domain ${r.status}`);
  return { verified: Boolean(r.body?.verified), verification: r.body?.verification ?? [] };
}

/** Pide a Vercel que vuelva a verificar y devuelve el estado. Nunca lanza por la verificación en sí. */
export async function verifyVercelDomain({ v, domain, fetchImpl = fetch }) {
  try { await call(fetchImpl, vurl(`/v9/projects/${proj(v)}/domains/${encodeURIComponent(domain)}/verify`, v.teamId), { method: 'POST', headers: vh(v.token) }); } catch { /* se lee el estado igual */ }
  return vercelDomainStatus({ v, domain, fetchImpl });
}

export async function removeVercelDomain({ v, domain, fetchImpl = fetch }) {
  const r = await call(fetchImpl, vurl(`/v9/projects/${proj(v)}/domains/${encodeURIComponent(domain)}`, v.teamId), { method: 'DELETE', headers: vh(v.token) });
  return r.ok || r.status === 404;
}

// --- Cloudflare DNS ---------------------------------------------------------------------------------------------------------
export async function listRecords({ token, zoneId, fqdn, fetchImpl }) {
  const r = await call(fetchImpl, `${CF}/zones/${encodeURIComponent(zoneId)}/dns_records?name=${encodeURIComponent(fqdn)}&per_page=100`, { headers: cfh(token) });
  if (!r.ok) throw err('DNS_READ_FAILED', `cloudflare dns list ${r.status}`);
  return r.body?.result ?? [];
}
const SITE_TYPES = new Set(['A', 'AAAA', 'CNAME']); // los que chocan con apuntar el sitio
const norm = (c) => String(c ?? '').trim().replace(/^"|"$/g, '').replace(/\.$/, '').toLowerCase();

/**
 * Escribe registros con la marca de Wyrd. `wanted` = [{ type, fqdn, content, priority? }]. Antes de escribir revisa TODOS:
 * un registro ajeno que choque (mismo nombre, y para el sitio cualquier A/AAAA/CNAME; para correo el mismo tipo con otro contenido)
 * se informa y no se escribe nada. Devuelve los ids creados, para poder deshacer.
 * @returns {Promise<{ created: string[], updated: string[] }>} lanza DNS_CONFLICT con `conflicts` o DNS_WRITE_FAILED (deshaciendo lo creado).
 */
export async function writeRecords({ token, zoneId, wanted, tag, fetchImpl = fetch }) {
  const plan = [];
  const conflicts = [];
  const multi = (t) => t === 'TXT' || t === 'MX'; // varios en el mismo nombre es normal
  for (const w of wanted) {
    const existing = await listRecords({ token, zoneId, fqdn: w.fqdn, fetchImpl });
    const same = (e) => e.type === w.type && norm(e.content) === norm(w.content);
    if (existing.some((e) => e.comment !== tag && same(e))) continue; // ya está tal cual (de otro): no se toca ni se reclama
    const blocking = existing.filter((e) => e.comment !== tag && (tag === SITE_TAG
      ? SITE_TYPES.has(e.type)
      : e.type === 'CNAME' || w.type === 'CNAME' || (!multi(w.type) && e.type === w.type))); // un CNAME no convive con nada más en su nombre
    if (blocking.length) { conflicts.push(...blocking.map((e) => ({ type: e.type, name: e.name, content: e.content }))); continue; }
    const mine = existing.find((e) => e.comment === tag && e.type === w.type && (!multi(w.type) || norm(e.content) === norm(w.content)));
    if (mine) { if (norm(mine.content) !== norm(w.content) || mine.proxied) plan.push({ action: 'update', id: mine.id, w }); continue; }
    plan.push({ action: 'create', w });
  }
  if (conflicts.length) throw err('DNS_CONFLICT', 'dns conflict', { conflicts });

  const created = [];
  const updated = [];
  try {
    for (const p of plan) {
      const body = { type: p.w.type, name: p.w.fqdn, content: p.w.content, ttl: 1, ...(p.w.type === 'MX' ? { priority: p.w.priority ?? 10 } : {}),
        ...(['A', 'AAAA', 'CNAME'].includes(p.w.type) ? { proxied: false } : {}), comment: tag };
      const r = p.action === 'create'
        ? await call(fetchImpl, `${CF}/zones/${encodeURIComponent(zoneId)}/dns_records`, { method: 'POST', headers: cfh(token), body: JSON.stringify(body) })
        : await call(fetchImpl, `${CF}/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(p.id)}`, { method: 'PATCH', headers: cfh(token), body: JSON.stringify(body) });
      if (!r.ok) throw err('DNS_WRITE_FAILED', `cloudflare dns write ${r.status}`);
      (p.action === 'create' ? created : updated).push(r.body?.result?.id ?? p.id);
    }
  } catch (e) {
    await deleteRecords({ token, zoneId, ids: created, fetchImpl }); // sólo lo que se creó en ESTA llamada
    throw e.code ? e : err('DNS_WRITE_FAILED', 'dns write failed');
  }
  return { created, updated };
}

export async function deleteRecords({ token, zoneId, ids, fetchImpl = fetch }) {
  for (const id of ids) {
    try { await call(fetchImpl, `${CF}/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(id)}`, { method: 'DELETE', headers: cfh(token) }); } catch { /* se sigue con los demás */ }
  }
}

/** Quita SÓLO los registros marcados por Wyrd (tag) en esos nombres. */
export async function removeTagged({ token, zoneId, fqdns, tag, fetchImpl = fetch }) {
  const ids = [];
  for (const fqdn of fqdns) for (const e of await listRecords({ token, zoneId, fqdn, fetchImpl })) if (e.comment === tag) ids.push(e.id);
  await deleteRecords({ token, zoneId, ids, fetchImpl });
  return ids.length;
}

// --- Orquestación -------------------------------------------------------------------------------------------------------------

/**
 * Conecta el sitio publicado a un dominio asignado: Vercel + DNS. Si algo falla se deshace lo que Wyrd hizo.
 * @returns {Promise<{ primary: string, verified: boolean, verification: object[] }>}
 */
export async function connectSite({ domain, zone, v, cfToken, fetchImpl = fetch }) {
  const t = siteTargets(domain, zone.name);
  const targets = await vercelTargets({ v, domain: t.primary, fetchImpl });
  const wanted = t.records.map((r) => ({ type: r.type, fqdn: r.fqdn, content: r.type === 'A' ? targets.ipv4 : targets.cname }));
  const addedVercel = [];
  let dns = null;
  try {
    // 1. el choque de DNS se detecta ANTES de tocar Vercel (writeRecords revisa todo y no escribe si hay choque)
    dns = await writeRecords({ token: cfToken, zoneId: zone.id, wanted, tag: SITE_TAG, fetchImpl });
    // 2. Vercel: la principal y, si toca, www con redirección a ella
    const main = await addVercelDomain({ v, domain: t.primary, fetchImpl });
    if (main.added) addedVercel.push(t.primary);
    if (t.www) { const w = await addVercelDomain({ v, domain: t.www, redirectTo: t.primary, fetchImpl }); if (w.added) addedVercel.push(t.www); }
    const st = (await verifyVercelDomain({ v, domain: t.primary, fetchImpl })) ?? main;
    return { primary: t.primary, verified: st.verified, verification: st.verification };
  } catch (e) {
    for (const d of addedVercel) await removeVercelDomain({ v, domain: d, fetchImpl }).catch(() => {});
    if (dns?.created?.length) await deleteRecords({ token: cfToken, zoneId: zone.id, ids: dns.created, fetchImpl });
    throw e;
  }
}

/** Desconecta: quita el dominio (y su www) de Vercel y SÓLO los registros que Wyrd creó. Nunca lanza. */
export async function disconnectSite({ domain, zone, v, cfToken, fetchImpl = fetch }) {
  const t = siteTargets(domain, zone.name);
  for (const d of [t.primary, t.www].filter(Boolean)) await removeVercelDomain({ v, domain: d, fetchImpl }).catch(() => {});
  await removeTagged({ token: cfToken, zoneId: zone.id, fqdns: t.records.map((r) => r.fqdn), tag: SITE_TAG, fetchImpl }).catch(() => {});
}
