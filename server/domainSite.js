// ---------------------------------------------------------------------------
// domainSite — registros DNS que Wyrd escribe en la zona de Cloudflare del cliente (F2, 2026-10-25; desde CF4 el sitio lo sirve
// server/sitesCf.js, el correo server/domainEmail.js).
// Reglas (Samuel):
//  - la dirección principal es la raíz (cuatre.net); `www` redirige a la raíz; un subdominio va solo;
//  - Wyrd sólo escribe los registros que necesita el sitio y los marca con un comentario («wyrd:site» / «wyrd:email»);
//    NUNCA pisa ni borra un registro que no creó él: si ya hay uno distinto en el mismo nombre, no escribe NADA y lo dice;
//  - antes de escribir se revisan los choques de todos los registros; si algo falla a medias se deshace lo que Wyrd alcanzó a hacer.
// Los tokens nunca van en errores ni registros.
// ---------------------------------------------------------------------------

const CF = 'https://api.cloudflare.com/client/v4';
export const SITE_TAG = 'wyrd:site';
export const EMAIL_TAG = 'wyrd:email';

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
