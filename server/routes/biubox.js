// BX1 (2026-12-23, Samuel: B, panel del cliente, ver todo): almacén BiuBox (3PL) de un sitio importado.
// - El dueño o el equipo conecta la llave en Ajustes del sitio: Wyrd la prueba con GET /account y la guarda CIFRADA
//   (forge_biubox_connections). Nunca vuelve a salir: el navegador solo ve cuenta, id de la llave, vencimiento y permisos.
// - El cliente (o socio) del grupo ligado al sitio ve, SOLO LEYENDO, seis listas de BiuBox. Wyrd solo hace GET a rutas fijas:
//   nada que cambie el almacén pasa por aquí. Mismas reglas de acceso que las analíticas (server/siteAccess.js).
// - Respuestas guardadas 30 s por sitio y página: BiuBox no da datos más frescos antes de 5 s y el límite es 120 consultas/min por llave.
// La dirección de la API sale de BIUBOX_API_BASE (pruebas por defecto; producción se cambia en Render sin tocar código).
import { createHmac, timingSafeEqual } from 'node:crypto';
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

/** Memoria de respuestas compartida entre las rutas y los avisos (un aviso la borra para ese sitio). */
export function createBiuboxCache() {
  const map = new Map();
  return {
    map,
    forget: (projectId) => { for (const k of map.keys()) if (k.startsWith(projectId + '|')) map.delete(k); },
  };
}

// BX2: X-Biubox-Signature = «t=<segundos>,v1=<hex>[,v1=<hex>]». HMAC-SHA256 de «<t>.<cuerpo tal como llegó>»; ±5 min; vale cualquier v1
// (al cambiar el secreto, BiuBox manda dos durante 24 h).
export function verifyBiuboxSignature(header, rawBody, secret, nowMs) {
  if (typeof header !== 'string' || !Buffer.isBuffer(rawBody) || !secret) return false;
  const parts = header.split(',').map((p) => p.trim().split('=', 2)).filter((p) => p.length === 2);
  const t = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (!/^\d{1,12}$/.test(t) || Math.abs(nowMs / 1000 - Number(t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest();
  return parts.some(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/i.test(v) && timingSafeEqual(expected, Buffer.from(v, 'hex')));
}

// BX2 (Samuel: B): solo lo importante llega a la campana del cliente. «Enviado» no: llegaría uno por paquete (se ve en la tabla).
export const BIUBOX_NOTIFY = {
  'order.out_of_stock': (d) => ['Pedido sin existencias', `El pedido ${d.number ?? ''} tiene piezas sin existencias en el almacén.`],
  'order.delivered': (d) => ['Pedido entregado', `El pedido ${d.number ?? ''} llegó a su destino.`],
  'return.requested': (d) => (d.change === 'pending' ? ['Devolución solicitada', `Un comprador pidió devolver el pedido ${d.order_number ?? ''}.`] : null),
  'product.low_coverage': (d) => ['Producto por acabarse', `El producto ${d.number ?? ''} está por debajo de su cobertura en el almacén.`],
  'lot.expiring': (d) => ['Lote por vencer', `El lote ${d.number ?? ''} de ${d.sku ?? ''} vence el ${d.expiration_date ?? ''}.`],
  'invoice.created': (d) => ['Factura nueva del almacén', `BiuBox emitió una factura nueva (${d.number ?? ''}).`],
};
const EVENT_KEEP_MS = 90 * 86_400_000;
const SECRET_RE = /^[\x21-\x7e]{16,300}$/;

/**
 * BX2: avisos de BiuBox, SIN sesión. DEBE registrarse ANTES del lector JSON global: la firma va sobre los bytes originales.
 * Orden (doc de BiuBox): comprobar firma → guardar (una vez por id) → contestar 204 → notificar después. Todo rechazo es 401 igual
 * (no se revela si el sitio existe o tiene secreto).
 */
export function registerBiuboxWebhook(app, express, deps) {
  const { getDb, decryptAES256, cache, logSitio = () => {}, now = () => Date.now() } = deps;
  app.post('/api/biubox/avisos/:projectId', express.raw({ type: () => true, limit: '256kb' }), async (req, res) => {
    const db = getDb();
    const { projectId } = req.params;
    if (!db) return res.status(503).end();
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(401).end();
    const { data: c, error } = await db.from('forge_biubox_connections').select('webhook_secret_enc').eq('project_id', projectId).maybeSingle();
    if (error) return res.status(500).end();   // BiuBox reintenta
    let secret = null;
    try { secret = c?.webhook_secret_enc ? decryptAES256(c.webhook_secret_enc) : null; } catch { secret = null; }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifyBiuboxSignature(req.get('x-biubox-signature'), rawBody, secret, now())) return res.status(401).end();
    let ev;
    try { ev = JSON.parse(rawBody.toString('utf8')); } catch { return res.status(400).end(); }
    if (typeof ev?.id !== 'string' || !ev.id || ev.id.length > 100 || typeof ev.type !== 'string' || ev.type.length > 80) return res.status(400).end();
    const d = ev.data && typeof ev.data === 'object' ? ev.data : {};
    const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
    const at = typeof ev.created_at === 'string' && !Number.isNaN(Date.parse(ev.created_at)) ? new Date(ev.created_at).toISOString() : null;
    const { error: insErr } = await db.from('forge_biubox_events').insert({
      project_id: projectId, event_id: ev.id, type: ev.type, number: str(d.number, 200), change: str(d.change, 80), occurred_at: at,
      received_at: new Date(now()).toISOString(),
    });
    if (insErr) {
      if (insErr.code === '23505') return res.status(204).end();   // repetido: ya se procesó
      logSitio('[biubox] aviso no guardado:', insErr.message);
      return res.status(500).end();
    }
    res.status(204).end();
    // Después de contestar: nada de esto puede tardar la respuesta a BiuBox.
    try {
      cache.forget(projectId);
      await db.from('forge_biubox_connections').update({ last_event_at: new Date(now()).toISOString(), last_event_type: ev.type.slice(0, 80) }).eq('project_id', projectId);
      await db.from('forge_biubox_events').delete().eq('project_id', projectId).lt('received_at', new Date(now() - EVENT_KEEP_MS).toISOString());
      const msg = ev.test === true ? null
        : ev.type === 'order.canceled' ? await shopCanceled(db, projectId, str(d.number, 200), now)
        : Object.hasOwn(BIUBOX_NOTIFY, ev.type) ? BIUBOX_NOTIFY[ev.type](d) : null;
      if (msg) {
        for (const userId of await clientsOf(db, projectId)) {
          const { error: nErr } = await db.from('notifications').insert({ user_id: userId, type: 'biubox', title: msg[0], body: msg[1], payload: { open: '/portal', event_id: ev.id }, read: false });
          if (nErr) logSitio('[biubox] notificación no guardada:', nErr.message);
        }
      }
    } catch (e) {
      logSitio('[biubox] aviso sin terminar:', e?.message ?? e);
    }
  });
}

/**
 * BX4: BiuBox canceló un pedido. Si vino de la tienda de Wyrd (número que BiuBox le dio, o el W-…), se marca cancelado y la
 * campana recuerda devolver el dinero (Wyrd no toca el dinero: Samuel eligió A). Si no, aviso genérico.
 */
export async function shopCanceled(db, projectId, number, now = () => Date.now()) {
  if (!number) return null;
  const find = (col) => db.from('forge_shop_orders').select('id, number, status, total, canceled_at').eq('project_id', projectId).eq(col, number).limit(1).maybeSingle();
  let { data: o } = await find('fulfillment_ref');
  if (!o) ({ data: o } = await find('number'));
  if (!o) return ['Pedido cancelado en el almacén', `Se canceló el pedido ${number} en el almacén.`];
  if (!o.canceled_at) await db.from('forge_shop_orders').update({ canceled_at: new Date(now()).toISOString() }).eq('id', o.id);
  const money = `$${Number(o.total).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return [`Se canceló ${o.number} en el almacén`, o.status === 'pagado' ? `Devuélvele ${money} al comprador desde Mercado Pago.` : 'No se había cobrado: no hay nada que devolver.'];
}

/** Cliente y socios de los grupos ligados al sitio (mismas tablas que siteAccess: el que ve la tarjeta es el que recibe el aviso). */
export async function clientsOf(db, projectId) {
  const [{ data: links }, { data: prevs }] = await Promise.all([
    db.from('crm_project_links').select('group_id').eq('forge_project_id', projectId),
    db.from('crm_client_previews').select('group_id').eq('forge_project_id', projectId),
  ]);
  const groupIds = [...new Set([...(links ?? []), ...(prevs ?? [])].map((r) => r.group_id))];
  if (!groupIds.length) return [];
  const { data: groups } = await db.from('crm_groups').select('deal_id, kind').in('id', groupIds);
  const dealIds = (groups ?? []).filter((g) => g.kind === 'project' && g.deal_id).map((g) => g.deal_id);
  if (!dealIds.length) return [];
  const [{ data: deals }, { data: partners }] = await Promise.all([
    db.from('deals').select('client_profile_id').in('id', dealIds),
    db.from('crm_deal_partners').select('profile_id').in('deal_id', dealIds),
  ]);
  return [...new Set([...(deals ?? []).map((x) => x.client_profile_id), ...(partners ?? []).map((x) => x.profile_id)].filter(Boolean))];
}

export function registerBiubox(app, deps) {
  const { supabaseAdmin, encryptAES256, decryptAES256, logSitio = () => {}, fetchImpl = fetch, now = () => Date.now(),
    apiBase = () => process.env.BIUBOX_API_BASE || BIUBOX_DEV_BASE, cache: shared = createBiuboxCache(), appUrl = () => 'https://nebustudio.app' } = deps;
  const { projectFor, clientSiteFor } = makeSiteAccess(supabaseAdmin);
  const cache = shared.map;
  const forget = shared.forget;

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
    .select('key_enc, key_id, account_name, expires_at, permissions, connected_at, webhook_secret_enc, last_event_at, last_event_type').eq('project_id', projectId).maybeSingle();
  const webhookUrl = (projectId) => `${appUrl().replace(/\/$/, '')}/api/biubox/avisos/${projectId}`;
  const status = (c, projectId) => ({
    ...(c ? { connected: true, accountName: c.account_name, keyId: c.key_id, expiresAt: c.expires_at, permissions: c.permissions ?? [], connectedAt: c.connected_at } : { connected: false }),
    webhookUrl: webhookUrl(projectId), hasWebhookSecret: Boolean(c?.webhook_secret_enc), lastEventAt: c?.last_event_at ?? null, lastEventType: c?.last_event_type ?? null,
  });
  const sendStatus = async (res, projectId) => {
    const { data, error } = await readConn(projectId);
    if (error) return res.status(500).json({ error: 'Could not read connection' });
    res.json(status(data, projectId));
  };

  app.get('/api/projects/:projectId/biubox', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    await sendStatus(res, p.id);
  });

  // BX2: el secreto del webhook (lo da BiuBox una sola vez). Va junto a la llave: sin llave conectada no hay dónde guardarlo.
  app.put('/api/projects/:projectId/biubox/webhook', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const secret = typeof req.body?.secret === 'string' ? req.body.secret.trim() : '';
    if (!SECRET_RE.test(secret)) return res.status(400).json({ error: 'secret_invalid' });
    const { data, error } = await supabaseAdmin.from('forge_biubox_connections').update({ webhook_secret_enc: encryptAES256(secret) }).eq('project_id', p.id).select('project_id');
    if (error) return res.status(500).json({ error: 'Could not save secret' });
    if (!data?.length) return res.status(409).json({ error: 'not_connected' });
    await sendStatus(res, p.id);
  });

  app.delete('/api/projects/:projectId/biubox/webhook', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { error } = await supabaseAdmin.from('forge_biubox_connections').update({ webhook_secret_enc: null }).eq('project_id', p.id);
    if (error) return res.status(500).json({ error: 'Could not delete secret' });
    await sendStatus(res, p.id);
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
    await sendStatus(res, p.id);   // cambiar la llave conserva el secreto del webhook
  });

  app.delete('/api/projects/:projectId/biubox', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { error } = await supabaseAdmin.from('forge_biubox_connections').delete().eq('project_id', p.id);
    if (error) return res.status(500).json({ error: 'Could not delete connection' });
    forget(p.id);
    await sendStatus(res, p.id);
  });

  app.get('/api/client/groups/:groupId/biubox', async (req, res) => {
    const site = await clientSiteFor(req, res);
    if (!site) return;
    if (!site.p) return res.json({ linked: false, connected: false });
    const { data, error } = await readConn(site.p.id);
    if (error) return res.status(500).json({ error: 'Could not read connection' });
    // lastEventAt: la tarjeta lo pregunta cada 30 s y recarga la lista si cambió (BX2). Es una lectura de Wyrd, no de BiuBox.
    res.json({ linked: true, connected: Boolean(data), accountName: data?.account_name ?? null, permissions: data?.permissions ?? [], lastEventAt: data?.last_event_at ?? null });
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
