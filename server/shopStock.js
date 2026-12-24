// BX5 (2026-12-24): la tienda sabe su inventario. Para cada producto de Ajustes → Cobro, las piezas disponibles en BiuBox
// (por SKU). Se guarda 1 minuto en la misma memoria que la tarjeta «Almacén» (`<proyecto>|…`): un aviso de BiuBox la borra.
// Sin BiuBox conectado → null (la tienda funciona como antes). BiuBox no contesta → null también: Samuel eligió A (la venta pasa).
import { BIUBOX_DEV_BASE } from './routes/biubox.js';

export const STOCK_TTL_MS = 60_000;
export const LOW_STOCK = 10;

/** La lista de la respuesta de /inventory, se llame como se llame (igual que la tarjeta «Almacén»). */
export function inventoryRows(body) {
  if (!body || typeof body !== 'object') return [];
  const list = Object.values(body).find((v) => Array.isArray(v)) ?? [];
  return list.filter((r) => r && typeof r === 'object');
}

/** { idDelSitio: piezas } solo para los productos del catálogo. Un SKU que BiuBox no tiene = 0 (agotado). */
export function stockByProduct(catalog, rows) {
  const bySku = new Map();
  for (const r of rows) {
    const sku = String(r.sku ?? '').toUpperCase();
    const n = Number(r.available_quantity);
    if (sku && Number.isFinite(n)) bySku.set(sku, (bySku.get(sku) ?? 0) + Math.max(0, Math.floor(n)));
  }
  return Object.fromEntries(catalog.map((p) => [p.id, bySku.get(String(p.sku).toUpperCase()) ?? 0]));
}

export function makeShopStock({ db, decryptAES256, cache, fetchImpl = fetch, now = () => Date.now(), logSitio = () => {},
  apiBase = () => process.env.BIUBOX_API_BASE || BIUBOX_DEV_BASE }) {
  /** Piezas por producto del catálogo, o null si no hay BiuBox o no contestó. */
  return async function stockFor(projectId, catalog) {
    if (!Array.isArray(catalog) || !catalog.length) return null;
    const ck = `${projectId}|stock`;
    const hit = cache.get(ck);
    let rows = hit && now() - hit.at < STOCK_TTL_MS ? hit.rows : null;
    if (!rows) {
      const { data } = await db.from('forge_biubox_connections').select('key_enc').eq('project_id', projectId).maybeSingle();
      if (!data?.key_enc) return null;
      let key;
      try { key = decryptAES256(data.key_enc); } catch { return null; }
      const base = apiBase();
      if (!/^https:\/\/[^/?#]+(\/[^?#]*)?$/.test(base)) return null;
      try {
        // shortcut: solo la primera página (100 productos de la cuenta); si una tienda tiene más, seguir next_cursor respetando wait_seconds.
        const res = await fetchImpl(`${base.replace(/\/$/, '')}/inventory`, {
          headers: { 'X-API-Key': key, Accept: 'application/json', 'Accept-Language': 'es' }, signal: AbortSignal.timeout(8_000),
        });
        if (res.status !== 200) { logSitio(`[existencias] ${projectId} · BiuBox respondió ${res.status}`); return null; }
        rows = inventoryRows(await res.json().catch(() => null));
      } catch (e) { logSitio(`[existencias] ${projectId} · BiuBox sin respuesta: ${e?.name ?? 'error'}`); return null; }
      cache.set(ck, { at: now(), rows });
    }
    return stockByProduct(catalog, rows);
  };
}
