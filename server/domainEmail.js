// ---------------------------------------------------------------------------
// domainEmail — enviar los correos de cuenta desde el dominio del cliente (F3, 2026-10-25).
//
// Resend pide registros DNS (SPF, DKIM, y a veces rastreo) para verificar un dominio. Como el dominio ya está en Cloudflare y
// asignado al proyecto, Wyrd los escribe solo, con la marca «wyrd:email» y sin pisar ningún registro ajeno (server/domainSite.js).
// Reglas:
//  - sólo registros de ENVÍO: el MX de «recepción» (correo entrante) y cualquier MX en la raíz NO se escriben nunca (secuestrarían
//    el correo que el dominio ya recibe);
//  - el dominio de correo es la ZONA (ana.com), aunque el sitio esté en un subdominio;
//  - mientras Resend no verifique, los correos siguen saliendo del remitente anterior (nada se corta);
//  - la llave por proyecto y el remitente se cambian después, con setupAccountEmail (que también rota la llave).
// Las llaves nunca van en errores ni registros.
// ---------------------------------------------------------------------------
import { writeRecords, removeTagged, EMAIL_TAG } from './domainSite.js';

const RESEND = 'https://api.resend.com';
const rh = (key) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
const err = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
async function call(fetchImpl, url, init) {
  const r = await fetchImpl(url, init);
  let body = null;
  try { body = await r.json(); } catch { /* sin cuerpo */ }
  return { ok: r.ok, status: r.status, body };
}

/** pending | verified | failed | none, a partir del estado de Resend. */
export const stateOf = (status) => (status === 'verified' ? 'verified' : status === 'failed' ? 'failed' : status ? 'pending' : 'none');

/** Nombre completo de un registro de Resend (viene relativo a la zona, o «@»). */
export function fqdnOf(name, zone) {
  const n = String(name ?? '').trim().replace(/\.$/, '');
  if (!n || n === '@' || n === zone) return zone;
  return n.endsWith(`.${zone}`) ? n : `${n}.${zone}`;
}

/** De los registros que pide Resend, los que Wyrd escribe: sólo envío (sin MX en la raíz ni de «recepción»). */
export function sendingRecords(records, zone) {
  return (records ?? [])
    .filter((r) => r && ['TXT', 'MX', 'CNAME'].includes(String(r.type).toUpperCase()))
    .filter((r) => String(r.record ?? '').toLowerCase() !== 'receiving')
    .map((r) => ({ type: String(r.type).toUpperCase(), fqdn: fqdnOf(r.name, zone), content: String(r.value ?? ''), ...(r.priority != null ? { priority: Number(r.priority) } : {}) }))
    .filter((w) => w.content && !(w.type === 'MX' && w.fqdn === zone));
}

async function findDomain({ resendKey, name, fetchImpl }) {
  const l = await call(fetchImpl, `${RESEND}/domains`, { headers: rh(resendKey) });
  if (!l.ok) throw err('RESEND_FAILED', `resend domains ${l.status}`);
  return (l.body?.data ?? []).find((d) => d.name === name) ?? null;
}

/** Estado de varios dominios con UNA sola lectura de Resend. */
export async function emailDomainStates({ resendKey, names, fetchImpl = fetch }) {
  const l = await call(fetchImpl, `${RESEND}/domains`, { headers: rh(resendKey) });
  if (!l.ok) throw err('RESEND_FAILED', `resend domains ${l.status}`);
  const byName = new Map((l.body?.data ?? []).map((d) => [d.name, d]));
  return Object.fromEntries(names.map((n) => [n, stateOf(byName.get(n)?.status)]));
}

/**
 * Registra el dominio en Resend (si falta), escribe sus registros en la zona y pide verificar.
 * @returns {Promise<{ state: 'pending'|'verified'|'failed', wrote: number }>}
 */
export async function prepareEmailDomain({ resendKey, cfToken, zone, fetchImpl = fetch }) {
  let dom = await findDomain({ resendKey, name: zone.name, fetchImpl });
  if (!dom) {
    const made = await call(fetchImpl, `${RESEND}/domains`, { method: 'POST', headers: rh(resendKey), body: JSON.stringify({ name: zone.name }) });
    if (!made.ok || !made.body?.id) throw err('RESEND_DOMAIN_FAILED', `resend create domain ${made.status}`, { detail: made.body?.message ?? null });
    dom = made.body;
  }
  const full = await call(fetchImpl, `${RESEND}/domains/${encodeURIComponent(dom.id)}`, { headers: rh(resendKey) });
  const records = full.ok ? full.body?.records : dom.records;
  const wanted = sendingRecords(records, zone.name);
  if (!wanted.length) throw err('RESEND_NO_RECORDS', 'resend returned no sending records');
  const { created, updated } = await writeRecords({ token: cfToken, zoneId: zone.id, wanted, tag: EMAIL_TAG, fetchImpl });
  await call(fetchImpl, `${RESEND}/domains/${encodeURIComponent(dom.id)}/verify`, { method: 'POST', headers: rh(resendKey) });
  const st = await findDomain({ resendKey, name: zone.name, fetchImpl });
  return { state: stateOf(st?.status) === 'none' ? 'pending' : stateOf(st?.status), wrote: created.length + updated.length };
}

/** «Revisar»: pide verificar de nuevo y devuelve el estado. Nunca escribe DNS. */
export async function checkEmailDomain({ resendKey, name, fetchImpl = fetch }) {
  const dom = await findDomain({ resendKey, name, fetchImpl });
  if (!dom) return { state: 'none' };
  if (dom.status !== 'verified') await call(fetchImpl, `${RESEND}/domains/${encodeURIComponent(dom.id)}/verify`, { method: 'POST', headers: rh(resendKey) });
  const st = await findDomain({ resendKey, name, fetchImpl });
  return { state: stateOf(st?.status) };
}

/** Quita sólo los registros de correo que Wyrd escribió (marca «wyrd:email») en los nombres que pidió Resend. */
export async function removeEmailRecords({ resendKey, cfToken, zone, fetchImpl = fetch }) {
  const dom = await findDomain({ resendKey, name: zone.name, fetchImpl });
  if (!dom) return 0;
  const full = await call(fetchImpl, `${RESEND}/domains/${encodeURIComponent(dom.id)}`, { headers: rh(resendKey) });
  const fqdns = [...new Set(sendingRecords(full.body?.records, zone.name).map((w) => w.fqdn))];
  return removeTagged({ token: cfToken, zoneId: zone.id, fqdns, tag: EMAIL_TAG, fetchImpl });
}
