// BX3b (2026-12-24): «enchufe de entrega» de la tienda. Un pedido pagado se manda solo al almacén (hoy: BiuBox, si el sitio
// lo tiene conectado). Idempotency-Key = id del pedido: reintentar nunca duplica. Si BiuBox no contesta se reintenta cada
// pocos minutos (≈24 h); si lo rechaza (dato inválido, SKU inexistente…) queda «rechazado» con el motivo y el cliente
// recibe un aviso. Faltan piezas → shortage_policy «wait» (Samuel eligió A): BiuBox lo recibe y espera las piezas.
import { BIUBOX_DEV_BASE, clientsOf } from './routes/biubox.js';

// 5, 10, 15… min (tope 60): 30 intentos ≈ 24 h. Se cuenta por intentos (no desde el pago) para que «Reenviar» tenga su propio plazo.
export const FULFILL_LIMITS = { retryMs: 5 * 60_000, maxRetryMs: 60 * 60_000, maxAttempts: 30, batch: 20 };

const clip = (v, n) => String(v ?? '').trim().slice(0, n);

/** El pedido tal como lo pide BiuBox (POST /orders). Solo datos de Wyrd: precios y SKU salieron de Ajustes al cobrar. */
export function biuboxOrderBody(order) {
  const b = order.buyer ?? {};
  const address = { name: clip(b.name, 120), street: clip(b.street, 200), city: clip(b.city, 120), state: clip(b.state, 120),
    postal_code: clip(b.postal_code, 5), phone: clip(b.phone, 30), email: clip(b.email, 200) };
  if (clip(b.neighborhood, 120)) address.neighborhood = clip(b.neighborhood, 120);
  return {
    reference: clip(order.number, 80),
    items: (Array.isArray(order.items) ? order.items : []).map((l) => ({ sku: l.sku, quantity: l.qty })),
    address,
    shortage_policy: 'wait',
  };
}

export function makeShopFulfill({ db, decryptAES256, fetchImpl = fetch, now = () => Date.now(), logSitio = () => {},
  apiBase = () => process.env.BIUBOX_API_BASE || BIUBOX_DEV_BASE, limits = FULFILL_LIMITS }) {
  const iso = (ms) => new Date(ms).toISOString();
  const save = (id, patch) => db.from('forge_shop_orders').update(patch).eq('id', id).eq('fulfillment_status', 'pendiente');

  async function keyFor(projectId) {
    const { data } = await db.from('forge_biubox_connections').select('key_enc').eq('project_id', projectId).maybeSingle();
    if (!data?.key_enc) return null;
    try { return decryptAES256(data.key_enc); } catch { return null; }
  }

  /** RT1: el enlace a la página de rastreo de BiuBox (null si la página está apagada o BiuBox no contesta a tiempo). */
  async function trackingUrl(base, key, number) {
    try {
      const res = await fetchImpl(`${base.replace(/\/$/, '')}/orders/${encodeURIComponent(number)}`, {
        signal: AbortSignal.timeout(8_000), headers: { 'X-API-Key': key, Accept: 'application/json', 'Accept-Language': 'es' } });
      if (!res.ok) return null;
      const u = (await res.json().catch(() => null))?.tracking_page_url;
      return typeof u === 'string' && /^https:\/\/[^\s"'<>\\]+$/.test(u) && u.length <= 500 ? u : null;
    } catch { return null; }
  }

  async function warn(order, reason) {
    try {
      const users = await clientsOf(db, order.project_id);
      if (users.length) await db.from('notifications').insert(users.map((user_id) => ({ user_id, type: 'shop', title: `El almacén no aceptó el pedido ${order.number}`,
        body: `${reason}. El pago sí entró: revísalo con tu equipo.`.slice(0, 300), payload: { open: '/portal', order: order.number }, read: false })));
    } catch (e) { logSitio(`[almacen] ${order.project_id} · aviso de rechazo falló: ${e?.message ?? e}`); }
  }

  /** Un intento. Devuelve el estado que quedó: 'enviado' | 'rechazado' | 'pendiente' | null (no va al almacén). */
  async function attempt(order) {
    const key = await keyFor(order.project_id);
    if (!key) {   // se desconectó BiuBox después de pagar: no hay a quién mandarlo
      await save(order.id, { fulfillment_status: 'rechazado', fulfillment_error: 'BiuBox ya no está conectado', fulfillment_next_at: null });
      await warn(order, 'BiuBox ya no está conectado');
      return 'rechazado';
    }
    const base = apiBase();
    let status = 0;
    let body = null;
    if (/^https:\/\/[^/?#]+(\/[^?#]*)?$/.test(base)) {
      try {
        const res = await fetchImpl(`${base.replace(/\/$/, '')}/orders`, {
          method: 'POST', signal: AbortSignal.timeout(30_000),
          headers: { 'X-API-Key': key, 'Idempotency-Key': `wyrd-${order.id}`, 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': 'es' },
          body: JSON.stringify(biuboxOrderBody(order)),
        });
        status = res.status;
        body = await res.json().catch(() => null);
      } catch (e) { logSitio(`[almacen] ${order.project_id} · BiuBox sin respuesta: ${e?.name ?? 'error'}`); }
    }
    const attempts = (Number(order.fulfillment_attempts) || 0) + 1;
    if (status >= 200 && status < 300) {
      const ref = clip(body?.number ?? order.number, 80);
      const tracking_url = await trackingUrl(base, key, ref);
      await save(order.id, { fulfillment_status: 'enviado', fulfillment_ref: ref, fulfillment_error: null, fulfillment_attempts: attempts, fulfillment_next_at: null, tracking_url });
      return 'enviado';
    }
    const retryable = status === 0 || status === 429 || status >= 500;
    if (!retryable || attempts >= limits.maxAttempts) {
      const reason = retryable ? 'BiuBox no respondió en 24 horas'
        : clip(body?.message, 240) || (status === 403 ? 'La llave de BiuBox no tiene el permiso para crear pedidos' : `BiuBox respondió ${status}`);
      await save(order.id, { fulfillment_status: 'rechazado', fulfillment_error: reason, fulfillment_attempts: attempts, fulfillment_next_at: null });
      logSitio(`[almacen] ${order.project_id} · ${order.number} rechazado (${status})`);
      await warn(order, reason);
      return 'rechazado';
    }
    const wait = Math.min(limits.retryMs * attempts, limits.maxRetryMs);
    await save(order.id, { fulfillment_attempts: attempts, fulfillment_next_at: iso(now() + wait) });
    return 'pendiente';
  }

  /** Al pagarse: solo si el sitio tiene BiuBox; si no, el pedido queda como antes (sin almacén). */
  async function start(order) {
    if (order.delivery === 'ninguno') return null;   // TG2: sin envío, no va al almacén
    if (!(await keyFor(order.project_id))) return null;
    const { data } = await db.from('forge_shop_orders').update({ fulfillment_status: 'pendiente', fulfillment_attempts: 0, fulfillment_next_at: iso(now()), fulfillment_error: null })
      .eq('id', order.id).is('fulfillment_status', null).select('id');
    if (!data?.length) return null;   // ya lo estaba manejando otro aviso
    return attempt({ ...order, fulfillment_attempts: 0 });
  }

  /** Reintentos pendientes (cada pocos minutos desde server.js). */
  async function sweep() {
    const { data, error } = await db.from('forge_shop_orders').select('id, project_id, number, items, buyer, fulfillment_attempts')
      .eq('fulfillment_status', 'pendiente').lte('fulfillment_next_at', iso(now())).order('fulfillment_next_at', { ascending: true }).limit(limits.batch);
    if (error) { logSitio(`[almacen] revisión falló: ${error.message}`); return 0; }
    for (const o of data ?? []) await attempt(o).catch((e) => logSitio(`[almacen] ${o.project_id} · intento falló: ${e?.message ?? e}`));
    return (data ?? []).length;
  }

  /** «Reenviar al almacén» (equipo): un pedido pagado y rechazado vuelve a intentarse desde cero. */
  async function retry(projectId, orderId) {
    const { data } = await db.from('forge_shop_orders').update({ fulfillment_status: 'pendiente', fulfillment_attempts: 0, fulfillment_error: null, fulfillment_next_at: iso(now()) })
      .eq('id', orderId).eq('project_id', projectId).eq('status', 'pagado').eq('fulfillment_status', 'rechazado')
      .select('id, project_id, number, items, buyer, fulfillment_attempts');
    const o = data?.[0];
    if (!o) return null;
    return attempt(o);
  }

  return { start, attempt, sweep, retry };
}
