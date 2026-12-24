import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakeDb.js';
import { makeShopStock, stockByProduct, inventoryRows, STOCK_TTL_MS } from './shopStock.js';
import { createBiuboxCache } from './routes/biubox.js';

// BX5: piezas por producto del catálogo, leídas de BiuBox por SKU; 1 minuto guardado; un aviso de BiuBox lo borra.
const P = '11111111-2222-3333-4444-555555555555';
const CATALOG = [{ id: 'gummy-pack', sku: 'SPT-PACK-001' }, { id: 'spicy-sampler', sku: 'SPT-PACK-999' }];

test('SKU → piezas del producto del sitio; un SKU que BiuBox no tiene = agotado; negativos o basura no cuentan', () => {
  assert.deepEqual(inventoryRows({ products: [{ sku: 'a' }, null, 3], next_cursor: null }), [{ sku: 'a' }]);
  assert.deepEqual(inventoryRows(null), []);
  assert.deepEqual(stockByProduct(CATALOG, [{ sku: 'spt-pack-001', available_quantity: 499 }, { sku: 'X', available_quantity: 'n' }]), { 'gummy-pack': 499, 'spicy-sampler': 0 });
  assert.deepEqual(stockByProduct(CATALOG, [{ sku: 'SPT-PACK-001', available_quantity: -3 }]), { 'gummy-pack': 0, 'spicy-sampler': 0 });
});

test('lee BiuBox una vez por minuto; un aviso de BiuBox (forget) obliga a releer; sin BiuBox o sin respuesta → null', async () => {
  let t = 0;
  let calls = 0;
  let status = 200;
  const cache = createBiuboxCache();
  const db = fakeDb({ forge_biubox_connections: [{ project_id: P, key_enc: 'enc:bbx_k' }] });
  const stockFor = makeShopStock({ db, decryptAES256: (s) => s.slice(4), cache: cache.map, now: () => t, apiBase: () => 'https://api.dev.biubox.io/fulfillment/v1',
    fetchImpl: async (url, o) => { calls++; assert.equal(url, 'https://api.dev.biubox.io/fulfillment/v1/inventory'); assert.equal(o.headers['X-API-Key'], 'bbx_k');
      return { status, json: async () => ({ products: [{ sku: 'SPT-PACK-001', available_quantity: 499 }] }) }; } });
  assert.deepEqual(await stockFor(P, CATALOG), { 'gummy-pack': 499, 'spicy-sampler': 0 });
  t += STOCK_TTL_MS - 1;
  await stockFor(P, CATALOG);
  assert.equal(calls, 1);
  cache.forget(P);
  await stockFor(P, CATALOG);
  assert.equal(calls, 2);
  t += STOCK_TTL_MS;
  status = 503;
  assert.equal(await stockFor(P, CATALOG), null);
  assert.equal(await stockFor('otro', CATALOG), null);
  assert.equal(await stockFor(P, []), null);
});
