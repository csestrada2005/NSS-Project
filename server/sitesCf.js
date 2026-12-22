// ---------------------------------------------------------------------------
// sitesCf — publicar sitios importados en Cloudflare (CF1, 2026-12-05). Desde CF4 (2026-12-06) es el único
// lugar donde se publica (Vercel se quitó; la columna forge_projects.site_host ya no se lee).
//  - un Worker (cloudflare/sitios-worker.js) sirve TODOS los sitios desde R2; se sube solo la primera vez que se usa en cada arranque;
//  - publicar sube solo los archivos nuevos (por huella sha256) y escribe el manifiesto AL FINAL (el sitio cambia de golpe);
//    se guarda el manifiesto anterior y se borra lo que ya no usa ni el actual ni el anterior;
//  - el dominio se conecta como «dominio propio» del Worker (Cloudflare pone registro y certificado). `www` redirige a la raíz.
// Reglas de domainSite: nunca se pisa un registro ajeno (choque → no se escribe nada); los registros viejos de Wyrd (wyrd:site) se quitan.
// La llave nunca va en errores ni registros.
// ---------------------------------------------------------------------------
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mapLimit } from './mapLimit.js';
import { fileURLToPath } from 'node:url';
import { listRecords, removeTagged, siteTargets, SITE_TAG } from './domainSite.js';

const CF = 'https://api.cloudflare.com/client/v4';
export const SITES_BUCKET = 'wyrd-sitios';
export const SITES_WORKER = 'wyrd-sitios';
const WORKER_FILE = fileURLToPath(new URL('../cloudflare/sitios-worker.js', import.meta.url));
const BLOCKING = new Set(['A', 'AAAA', 'CNAME']);

const err = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const keyPath = (key) => key.split('/').map(encodeURIComponent).join('/');

/**
 * @param {{ token: string, accountId: string, fetchImpl?: typeof fetch, log?: (l: string) => void }} c
 */
export function cfSites({ token, accountId, fetchImpl = fetch, log = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const acc = `${CF}/accounts/${encodeURIComponent(accountId)}`;
  const auth = { Authorization: `Bearer ${token}` };
  const api = async (url, init = {}) => {
    const r = await fetchImpl(url, { ...init, headers: { ...auth, ...(init.headers ?? {}) } });
    let body = null;
    try { body = await r.json(); } catch { /* sin cuerpo */ }
    return { ok: r.ok, status: r.status, body };
  };
  const obj = (key) => `${acc}/r2/buckets/${SITES_BUCKET}/objects/${keyPath(key)}`;
  // P3: la API de Cloudflare permite ~1200 pedidos cada 5 min; un sitio de 1600+ archivos (Clínica Ser) los rebasa en la 1.ª publicación.
  // Con 429 (o 5xx) se espera lo que pide Retry-After (o 2, 4, 8… s, máx. 60) y se reintenta, hasta ~6 min por archivo.
  const putObj = async (key, bytes, type = 'application/octet-stream') => {
    for (let attempt = 0; ; attempt++) {
      const r = await fetchImpl(obj(key), { method: 'PUT', headers: { ...auth, 'Content-Type': type }, body: bytes });
      if (r.ok) return;
      if ((r.status !== 429 && r.status < 500) || attempt >= 9) throw err('R2_WRITE_FAILED', `r2 put ${r.status}`);
      const after = Number(r.headers?.get?.('retry-after'));
      await sleep(1000 * Math.min(60, after > 0 ? after : 2 ** (attempt + 1)));
    }
  };
  const getJson = async (key) => {
    const r = await fetchImpl(obj(key), { headers: auth });
    if (r.status === 404) return null;
    if (!r.ok) throw err('R2_READ_FAILED', `r2 get ${r.status}`);
    return r.json();
  };
  const delObj = async (key) => { await fetchImpl(obj(key), { method: 'DELETE', headers: auth }).catch(() => {}); };

  let ready = null;
  /** Almacén + Worker (una vez por arranque; si falla, el siguiente intento lo repite). */
  const ensureWorker = () => {
    ready ??= (async () => {
      const b = await api(`${acc}/r2/buckets`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: SITES_BUCKET }) });
      if (!b.ok && b.status !== 409) throw err('R2_BUCKET_FAILED', `r2 bucket ${b.status}`);
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify({
        main_module: 'worker.js', compatibility_date: '2025-01-01',
        bindings: [{ type: 'r2_bucket', name: 'SITES', bucket_name: SITES_BUCKET }],
      })], { type: 'application/json' }));
      form.append('worker.js', new Blob([readFileSync(WORKER_FILE)], { type: 'application/javascript+module' }), 'worker.js');
      const w = await api(`${acc}/workers/scripts/${SITES_WORKER}`, { method: 'PUT', body: form });
      if (!w.ok) throw err('WORKER_UPLOAD_FAILED', `worker upload ${w.status}`);
      log('[sitios-cf] servidor de sitios al día');
    })().catch((e) => { ready = null; throw e; });
    return ready;
  };

  /**
   * Publica los archivos ya preparados (prepareStaticFiles). 404.html genérico si el sitio no trae uno.
   * @param {{ projectId: string, files: { path: string, bytes: Buffer, type?: string }[], fallback404: Buffer }} a
   */
  async function publish({ projectId, files, fallback404 }) {
    await ensureWorker();
    const base = `sites/${projectId}`;
    const list = files.some((f) => f.path === '404.html') ? files : [...files, { path: '404.html', bytes: fallback404, type: 'text/html' }];
    const current = await getJson(`${base}/manifest.json`);
    const prev = await getJson(`${base}/manifest.prev.json`);
    const have = new Set(Object.values(current?.files ?? {}).map((f) => f.h));
    const manifest = { files: {} };
    const todo = new Map();   // hash → bytes, solo lo que Cloudflare no tiene (un archivo repetido se sube una vez)
    for (const f of list) {
      const h = sha256(f.bytes);
      manifest.files[f.path] = { h, t: f.type || 'application/octet-stream' };
      if (!have.has(h)) todo.set(h, f.bytes);
    }
    await mapLimit([...todo], 8, ([h, bytes]) => putObj(`${base}/f/${h}`, bytes));
    const uploaded = todo.size;
    if (current) await putObj(`${base}/manifest.prev.json`, Buffer.from(JSON.stringify(current)), 'application/json');
    await putObj(`${base}/manifest.json`, Buffer.from(JSON.stringify(manifest)), 'application/json');   // aquí cambia el sitio
    const keep = new Set([...Object.values(manifest.files), ...Object.values(current?.files ?? {})].map((f) => f.h));
    const stale = [...new Set(Object.values(prev?.files ?? {}).map((f) => f.h))].filter((h) => !keep.has(h));
    for (const h of stale) await delObj(`${base}/f/${h}`);
    log(`[sitios-cf] ${projectId} · publicado (${list.length} archivos, ${uploaded} nuevos, ${stale.length} viejos borrados)`);
    return { files: list.length, uploaded };
  }

  const attached = async (hostname) => {
    const r = await api(`${acc}/workers/domains?hostname=${encodeURIComponent(hostname)}`);
    if (!r.ok) throw err('CF_DOMAIN_READ_FAILED', `workers domains ${r.status}`);
    return (r.body?.result ?? []).filter((d) => d.hostname === hostname);
  };

  /**
   * Conecta el dominio al servidor de sitios. Antes de escribir revisa TODOS los nombres: un A/AAAA/CNAME ajeno → DNS_CONFLICT sin tocar nada.
   * @returns {Promise<{ primary: string }>}
   */
  async function attachDomain({ projectId, domain, zone }) {
    await ensureWorker();
    const t = siteTargets(domain, zone.name);
    const names = [t.primary, t.www].filter(Boolean);
    const conflicts = [];
    for (const n of names) {
      for (const e of await listRecords({ token, zoneId: zone.id, fqdn: n, fetchImpl })) {
        if (BLOCKING.has(e.type) && e.comment !== SITE_TAG && !(await attached(n)).some((d) => d.service === SITES_WORKER)) conflicts.push({ type: e.type, name: e.name, content: e.content });
      }
    }
    if (conflicts.length) throw err('DNS_CONFLICT', 'dns conflict', { conflicts });
    await removeTagged({ token, zoneId: zone.id, fqdns: names, tag: SITE_TAG, fetchImpl });   // registros de Vercel que puso Wyrd

    const written = [];
    try {
      await putObj(`hosts/${t.primary}.json`, Buffer.from(JSON.stringify({ projectId })), 'application/json');
      written.push(t.primary);
      if (t.www) { await putObj(`hosts/${t.www}.json`, Buffer.from(JSON.stringify({ redirect: `https://${t.primary}` })), 'application/json'); written.push(t.www); }
      for (const n of names) {
        const r = await api(`${acc}/workers/domains`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ environment: 'production', hostname: n, service: SITES_WORKER, zone_id: zone.id }) });
        if (!r.ok) throw err('CF_DOMAIN_ATTACH_FAILED', `workers domain ${r.status}${r.body?.errors?.[0]?.code ? ` (${r.body.errors[0].code})` : ''}`);
      }
    } catch (e) {
      await detachDomain({ domain, zone }).catch(() => {});
      throw e;
    }
    log(`[sitios-cf] ${projectId} · ${names.join(' + ')} conectado al servidor de sitios`);
    return { primary: t.primary };
  }

  /**
   * B-4: vuelve a la publicación anterior en segundos. Intercambia los manifiestos (el actual pasa a ser «anterior», así se puede regresar);
   * los archivos de los dos siguen en R2 porque publicar solo borra lo que ya no está en ninguno. El servidor de sitios tarda ≤10 s en verlo.
   */
  async function rollback({ projectId }) {
    const base = `sites/${projectId}`;
    const current = await getJson(`${base}/manifest.json`);
    const prev = await getJson(`${base}/manifest.prev.json`);
    if (!current || !prev) throw err('NO_PREVIOUS', 'no hay una publicación anterior');
    await putObj(`${base}/manifest.prev.json`, Buffer.from(JSON.stringify(current)), 'application/json');
    await putObj(`${base}/manifest.json`, Buffer.from(JSON.stringify(prev)), 'application/json');   // aquí cambia el sitio
    log(`[sitios-cf] ${projectId} · vuelta a la publicación anterior`);
  }

  /** Quita el dominio (y su www) del servidor de sitios. Nunca lanza. */
  async function detachDomain({ domain, zone }) {
    const t = siteTargets(domain, zone.name);
    for (const n of [t.primary, t.www].filter(Boolean)) {
      try { for (const d of await attached(n)) if (d.service === SITES_WORKER) await api(`${acc}/workers/domains/${encodeURIComponent(d.id)}`, { method: 'DELETE' }); } catch { /* se sigue */ }
      await delObj(`hosts/${n}.json`);
    }
  }

  /**
   * CF3: al borrar el proyecto, el sitio deja de servirse: se sueltan sus dominios y se borran sus archivos y manifiestos.
   * Todo archivo vivo está en el manifiesto actual o en el anterior (publicar borra los demás). Nunca lanza.
   * @param {{ projectId: string, domains: { domain: string, zone: { id: string, name: string } }[] }} a
   */
  async function removeSite({ projectId, domains = [] }) {
    for (const d of domains) await detachDomain(d).catch(() => {});
    const base = `sites/${projectId}`;
    const current = await getJson(`${base}/manifest.json`).catch(() => null);
    const prev = await getJson(`${base}/manifest.prev.json`).catch(() => null);
    await delObj(`${base}/manifest.json`);   // primero el manifiesto: el sitio deja de servirse aunque falle lo demás
    await delObj(`${base}/manifest.prev.json`);
    const hashes = new Set([...Object.values(current?.files ?? {}), ...Object.values(prev?.files ?? {})].map((f) => f.h));
    for (const h of hashes) await delObj(`${base}/f/${h}`);
    log(`[sitios-cf] ${projectId} · sitio retirado (${domains.length} dominios, ${hashes.size} archivos)`);
  }

  return { ensureWorker, publish, rollback, attachDomain, detachDomain, removeSite };
}
