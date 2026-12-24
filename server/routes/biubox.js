// BX1 (2026-12-23, Samuel: B, panel del cliente, ver todo): almacén BiuBox (3PL) de un sitio importado.
// - El dueño o el equipo conecta la llave en Ajustes del sitio: Wyrd la prueba con GET /account y la guarda CIFRADA
//   (forge_biubox_connections). Nunca vuelve a salir: el navegador solo ve cuenta, id de la llave, vencimiento y permisos.
// - El cliente (o socio) del grupo ligado al sitio ve, SOLO LEYENDO, seis listas de BiuBox. Wyrd solo hace GET a rutas fijas:
//   nada que cambie el almacén pasa por aquí. Mismas reglas de acceso que las analíticas (server/siteAccess.js).
// - Respuestas guardadas 30 s por sitio y página: BiuBox no da datos más frescos antes de 5 s y el límite es 120 consultas/min por llave.
// La dirección de la API sale de BIUBOX_API_BASE (pruebas por defecto; producción se cambia en Render sin tocar código).
import { makeSiteAccess } from '../siteAccess.js';

export const BIUBOX_DEV_BASE = 'https://api.dev.biubox.io/fulfillment/v1';
export const BIUBOX_SECTIONS = {
  orders: { path: '/orders', items: true, days: 30 },
  inventory: { path: '/inventory' },
  inbound: { path: '/inbound-shipments', items: true },
  returns: { path: '/returns' },
  invoices: { path: '/invoices' },
  activity: { path: '/activity' },
};
const CACHE_MS = 30_000;
const CACHE_MAX = 500;
const KEY_RE = /^bbx_[\x21-\x7e]{4,296}$/;   // empieza con bbx_ (doc de BiuBox), sin espacios

/** Día de la Ciudad de México (AAAA-MM-DD), `back` días atrás: así cuenta BiuBox las fechas. */
export function mxDay(now, back = 0) {
  return new Date(now - back * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
}

/** Lo que el navegador ve de un error de BiuBox: nunca el mensaje crudo ni la llave. */
export function biuboxError(r) {
  if (r.status === 401) return [502, { error: 'key_invalid' }];   // venció, se revocó o se limitó por IP
  if (r.status === 403) return [403, { error: 'no_permission' }];
  if (r.status === 404) return [404, { error: 'unavailable' }];   // función no habilitada en la cuenta
  if (r.status === 429 || r.status === 503) return [503, { error: 'busy', retryAfter: r.retryAfter }];
  return [502, { error: 'unreachable' }];
}

export function registerBiubox(app, deps) {
  const { supabaseAdmin, encryptAES256, decryptAES256, logSitio = () => {}, fetchImpl = fetch, now = () => Date.now(),
    apiBase = () => process.env.BIUBOX_API_BASE || BIUBOX_DEV_BASE } = deps;
  const { projectFor, clientSiteFor } = makeSiteAccess(supabaseAdmin);
  const cache = new Map();
  const forget = (projectId) => { for (const k of cache.keys()) if (k.startsWith(projectId + '|')) cache.delete(k); };

  async function call(key, path, params = {}) {
    const base = apiBase();
    if (!/^https:\/\/[^/?#]+(\/[^?#]*)?$/.test(base)) return { status: 0 };
    const q = new URLSearchParams(params).toString();
    try {
      const res = await fetchImpl(`${base.replace(/\/$/, '')}${path}${q ? `?${q}` : ''}`, {
        headers: { 'X-API-Key': key, Accept: 'application/json', 'Accept-Language': 'es' }, signal: AbortSignal.timeout(30_000),
      });
      const retry = Number(res.headers?.get?.('retry-after'));
      return { status: res.status, body: await res.json().catch(() => null), retryAfter: Number.isFinite(retry) && retry > 0 ? retry : null };
    } catch (e) {
      logSitio('[biubox] sin respuesta:', e?.name ?? 'error');
      return { status: 0 };
    }
  }

  const readConn = (projectId) => supabaseAdmin.from('forge_biubox_connections')
    .select('key_enc, key_id, account_name, expires_at, permissions, connected_at').eq('project_id', projectId).maybeSingle();
  const status = (c) => (c ? { connected: true, accountName: c.account_name, keyId: c.key_id, expiresAt: c.expires_at, permissions: c.permissions ?? [], connectedAt: c.connected_at } : { connected: false });

  app.get('/api/projects/:projectId/biubox', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { data, error } = await readConn(p.id);
    if (error) return res.status(500).json({ error: 'Could not read connection' });
    res.json(status(data));
  });

  app.put('/api/projects/:projectId/biubox', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (!KEY_RE.test(key)) return res.status(400).json({ error: 'key_invalid' });
    const r = await call(key, '/account');
    if (r.status === 401) return res.status(400).json({ error: 'key_invalid' });
    if (r.status !== 200 || !r.body) { const [s, j] = biuboxError(r); return res.status(s).json(j); }
    const row = {
      project_id: p.id, key_enc: encryptAES256(key), key_id: String(r.body.api_key_id ?? '').slice(0, 80) || null,
      account_name: String(r.body.name ?? '').slice(0, 200) || null, expires_at: r.body.expires_at ?? null,
      permissions: Array.isArray(r.body.permissions) ? r.body.permissions.map(String).slice(0, 50) : [],
      connected_by: req.userId, connected_at: new Date(now()).toISOString(),
    };
    const { error } = await supabaseAdmin.from('forge_biubox_connections').upsert(row, { onConflict: 'project_id' });
    if (error) { logSitio('[biubox] save error:', error.message); return res.status(500).json({ error: 'Could not save connection' }); }
    forget(p.id);
    res.json(status(row));
  });

  app.delete('/api/projects/:projectId/biubox', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { error } = await supabaseAdmin.from('forge_biubox_connections').delete().eq('project_id', p.id);
    if (error) return res.status(500).json({ error: 'Could not delete connection' });
    forget(p.id);
    res.json({ connected: false });
  });

  app.get('/api/client/groups/:groupId/biubox', async (req, res) => {
    const site = await clientSiteFor(req, res);
    if (!site) return;
    if (!site.p) return res.json({ linked: false, connected: false });
    const { data, error } = await readConn(site.p.id);
    if (error) return res.status(500).json({ error: 'Could not read connection' });
    res.json({ linked: true, connected: Boolean(data), accountName: data?.account_name ?? null, permissions: data?.permissions ?? [] });
  });

  app.get('/api/client/groups/:groupId/biubox/:section', async (req, res) => {
    const sec = Object.hasOwn(BIUBOX_SECTIONS, req.params.section) ? BIUBOX_SECTIONS[req.params.section] : null;
    if (!sec) return res.status(404).json({ error: 'Not found' });
    const cursor = req.query.cursor;
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 2000)) return res.status(400).json({ error: 'Invalid cursor' });
    const site = await clientSiteFor(req, res);
    if (!site) return;
    if (!site.p) return res.status(404).json({ error: 'not_connected' });
    const ck = `${site.p.id}|${req.params.section}|${cursor ?? ''}`;
    const hit = cache.get(ck);
    if (hit && now() - hit.at < CACHE_MS) return res.json(hit.body);
    const { data: c, error } = await readConn(site.p.id);
    if (error) return res.status(500).json({ error: 'Could not read connection' });
    if (!c) return res.status(404).json({ error: 'not_connected' });
    const params = { ...(sec.items ? { include_items: 'true' } : {}), ...(cursor ? { cursor } : {}) };
    if (sec.days) Object.assign(params, { start_date: mxDay(now(), sec.days), end_date: mxDay(now()), limit: '50' });
    let key;
    try { key = decryptAES256(c.key_enc); } catch { return res.status(502).json({ error: 'key_invalid' }); }
    const r = await call(key, sec.path, params);
    if (r.status !== 200 || !r.body || typeof r.body !== 'object') {
      if (r.status !== 403 && r.status !== 404) logSitio(`[biubox] ${req.params.section} ${r.status}`);
      const [s, j] = biuboxError(r); return res.status(s).json(j);
    }
    // shortcut: pasa la respuesta de BiuBox tal cual (es del cliente: sus pedidos y sus compradores); si algún día se comparte con
    // alguien más que el cliente o su socio, filtrar campos aquí.
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(ck, { at: now(), body: r.body });
    res.json(r.body);
  });
}
