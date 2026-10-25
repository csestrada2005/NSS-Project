// ---------------------------------------------------------------------------
// domainPurchase — buscar y comprar dominios por la API de Registrar de Cloudflare (F4, 2026-10-25). GASTA DINERO REAL de Nebu.
//
// Protecciones (Samuel, 2026-10-25):
//  - sólo se compra lo que `domain-check` dice `registrable`, de nivel `standard` y con precio <= tope (15 USD por defecto);
//    un premium o un precio mayor se rechaza SIN llamar a registrar;
//  - hay que escribir el nombre exacto del dominio para confirmar (`confirm`);
//  - un candado por dominio evita doble clic / dos pedidos a la vez; y un dominio que ya está en la cuenta no se vuelve a comprar;
//  - si el registro queda `in_progress`, `action_required`, `failed` o `blocked` NO se reintenta solo (no se paga dos veces).
// Se compra 1 año, sin renovación automática (la API la deja apagada): hay que renovar a mano o activarla en Cloudflare.
// El token nunca va en errores ni registros.
// ---------------------------------------------------------------------------
import { normalizeDomain, accountZoneFor, createZone } from './domainGrants.js';

const CF = 'https://api.cloudflare.com/client/v4';
export const DEFAULT_MAX_PRICE_USD = 15;

const headers = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
async function call(fetchImpl, url, init) {
  const r = await fetchImpl(url, init);
  let body = null;
  try { body = await r.json(); } catch { /* sin cuerpo */ }
  return { ok: r.ok, status: r.status, body };
}
const err = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
const price = (d) => Number(d?.pricing?.registration_cost);
/** Los errores que Cloudflare devuelve («código: mensaje»), para decirle al usuario el motivo real. Nunca lleva el token. */
const cfDetail = (body) => (body?.errors ?? []).map((e) => (e.code ? `${e.code}: ${e.message}` : e.message)).filter(Boolean).join(' | ') || null;
// Cloudflare devuelve la lista como result.domains o como result (se vieron las dos formas en el probe).
const domainsOf = (body) => body?.result?.domains ?? (Array.isArray(body?.result) ? body.result : body?.domains ?? []);

// Extensiones que Cloudflare registra sólo con datos extra del registrante (`contact_extensions`: tipo de registrante, etc.).
// Hoy Wyrd no los pide: se avisan antes de intentar. Si aparece otra, el rechazo de Cloudflare se traduce igual (EXTENSION_NEEDS_DATA).
export const NEEDS_CONTACT_DATA = new Set(['uk', 'us', 'ca']);
const tldOf = (name) => String(name ?? '').split('.').pop();

/** Lo que se le muestra al usuario por cada resultado. `buyable` = se puede comprar con las reglas de arriba. */
export function describeResult(d, maxPrice = DEFAULT_MAX_PRICE_USD) {
  const p = price(d);
  const standard = d?.tier === 'standard';
  return {
    name: d.name,
    registrable: Boolean(d.registrable),
    price: Number.isFinite(p) ? p : null,
    renewal: Number.isFinite(Number(d?.pricing?.renewal_cost)) ? Number(d.pricing.renewal_cost) : null,
    currency: d?.pricing?.currency ?? 'USD',
    buyable: Boolean(d.registrable) && standard && Number.isFinite(p) && p <= maxPrice && !NEEDS_CONTACT_DATA.has(tldOf(d.name)),
    reason: d.registrable ? (!standard ? 'premium' : NEEDS_CONTACT_DATA.has(tldOf(d.name)) ? 'needs_data' : p > maxPrice ? 'too_expensive' : null) : d.reason ?? 'unavailable',
  };
}

/** Busca un nombre en las extensiones que la API deja registrar. Si escribió una extensión (ana.mx) la comprueba también. */
export async function searchDomains({ token, accountId, q, maxPrice = DEFAULT_MAX_PRICE_USD, fetchImpl = fetch }) {
  const raw = String(q ?? '').trim().toLowerCase();
  const base = raw.replace(/^https?:\/\//, '').replace(/[/?#].*$/, '');
  if (!/^[a-z0-9][a-z0-9.-]{1,60}$/.test(base)) throw err('BAD_QUERY', 'bad query');
  const label = base.split('.')[0];
  const s = await call(fetchImpl, `${CF}/accounts/${encodeURIComponent(accountId)}/registrar/domain-search?q=${encodeURIComponent(label)}&limit=15`, { headers: headers(token) });
  if (!s.ok) throw err('SEARCH_FAILED', `cloudflare search ${s.status}`);
  const found = [...domainsOf(s.body)];
  // Si escribió el dominio completo (ana.com.mx), se comprueba aparte: la búsqueda no lista todas las extensiones.
  if (base.includes('.')) {
    const c = await call(fetchImpl, `${CF}/accounts/${encodeURIComponent(accountId)}/registrar/domain-check`, { method: 'POST', headers: headers(token), body: JSON.stringify({ domains: [base] }) });
    const one = c.ok ? domainsOf(c.body)[0] : null;
    if (one && !found.some((d) => d.name === one.name)) found.unshift(one);
  }
  return found.map((d) => describeResult(d, maxPrice));
}

const inFlight = new Set();

/**
 * Compra un dominio. `confirm` debe ser EXACTAMENTE el nombre. Devuelve { domain, price, state, zone } o lanza Error con `code`:
 * BAD_DOMAIN, CONFIRM_MISMATCH, ALREADY_OWNED, BUSY, NOT_REGISTRABLE (reason), NOT_BUYABLE (premium/precio), REGISTER_FAILED,
 * NOT_COMPLETED (state: in_progress|action_required|failed|blocked). Nunca reintenta un registro.
 */
export async function purchaseDomain({ token, accountId, name: rawName, confirm, maxPrice = DEFAULT_MAX_PRICE_USD, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), pollTimes = 15, pollMs = 2000 }) {
  const name = normalizeDomain(rawName);
  if (!name || name.startsWith('www.')) throw err('BAD_DOMAIN', 'bad domain');
  if (String(confirm ?? '').trim().toLowerCase() !== name) throw err('CONFIRM_MISMATCH', 'confirmation does not match');
  if (inFlight.has(name)) throw err('BUSY', 'purchase already running');
  inFlight.add(name);
  try {
    if (await accountZoneFor({ token, accountId, domain: name, fetchImpl })) throw err('ALREADY_OWNED', 'already in the account');
    const acc = encodeURIComponent(accountId);
    const c = await call(fetchImpl, `${CF}/accounts/${acc}/registrar/domain-check`, { method: 'POST', headers: headers(token), body: JSON.stringify({ domains: [name] }) });
    if (!c.ok) throw err('REGISTER_FAILED', `cloudflare check ${c.status}`, { detail: cfDetail(c.body) });
    const entry = domainsOf(c.body).find((d) => d.name === name);
    if (!entry?.registrable) throw err('NOT_REGISTRABLE', 'not registrable', { reason: entry?.reason ?? 'unavailable' });
    const d = describeResult(entry, maxPrice);
    if (!d.buyable) throw err('NOT_BUYABLE', 'not buyable', { reason: d.reason, price: d.price });

    const reg = await call(fetchImpl, `${CF}/accounts/${acc}/registrar/registrations`, { method: 'POST', headers: headers(token), body: JSON.stringify({ domain_name: name }) });
    if (!reg.ok) {
      const detail = cfDetail(reg.body);
      if (/contact_extensions/.test(detail ?? '')) throw err('EXTENSION_NEEDS_DATA', 'extension needs registrant data', { detail });
      throw err('REGISTER_FAILED', `cloudflare register ${reg.status}`, { detail });
    }
    let state = reg.body?.result?.state ?? (reg.status === 201 ? 'succeeded' : 'in_progress');
    for (let i = 0; state === 'in_progress' && i < pollTimes; i += 1) {
      await sleep(pollMs);
      const s = await call(fetchImpl, `${CF}/accounts/${acc}/registrar/registrations/${encodeURIComponent(name)}/registration-status`, { headers: headers(token) });
      if (s.ok) state = s.body?.result?.state ?? state;
    }
    if (state !== 'succeeded') throw err('NOT_COMPLETED', `registration ${state}`, { state });

    // El dominio queda en la cuenta: su zona debería existir sola; si tarda, se espera un poco y, si no aparece, se crea.
    let zone = null;
    for (let i = 0; i < 5 && !zone; i += 1) { zone = await accountZoneFor({ token, accountId, domain: name, fetchImpl }); if (!zone) await sleep(pollMs); }
    if (!zone) zone = await createZone({ token, accountId, name, fetchImpl });
    return { domain: name, price: d.price, state, zone };
  } finally {
    inFlight.delete(name);
  }
}
