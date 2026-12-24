import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser, asAnon, rejected } from './pgHarness.js';

// BX3a: la migración 20240181 contra un Postgres real. Llave de Mercado Pago y datos de compradores: solo el servidor.
const mig = readFileSync(new URL('../supabase/migrations/20240181000000_forge_shop.sql', import.meta.url), 'utf8');

async function world() {
  const db = await newDb();
  await db.exec('create table public.forge_projects (id uuid primary key default gen_random_uuid());');
  await db.exec(mig);
  await db.exec(mig);
  const p = (await db.query('insert into public.forge_projects default values returning id')).rows[0].id;
  const u = (await db.query("insert into auth.users (email) values ('a@x.com') returning id")).rows[0].id;
  return { db, p, u };
}
const order = "insert into public.forge_shop_orders (project_id, number, items, total, buyer) values ($1, $2, '[]', $3, '{}')";

test('pedidos: total mayor que 0, número único por sitio, estado solo pendiente/pagado; borrar el sitio los borra', async () => {
  const { db, p } = await world();
  await db.query(order, [p, 'W1', 720]);
  assert.equal(await rejected(db, order, [p, 'W1', 720]), true);
  assert.equal(await rejected(db, order, [p, 'W2', 0]), true);
  assert.equal(await rejected(db, "update public.forge_shop_orders set status = 'reembolsado'"), true);
  await db.query("update public.forge_shop_orders set status = 'pagado'");
  await db.query("insert into public.forge_shop_settings (project_id, catalog, shipping_fee) values ($1, '[]', 150)", [p]);
  assert.equal(await rejected(db, 'update public.forge_shop_settings set shipping_fee = -1'), true);
  assert.equal(await rejected(db, "update public.forge_shop_settings set catalog = '{}'"), true);
  await db.query('delete from public.forge_projects where id = $1', [p]);
  assert.equal((await db.query('select 1 from public.forge_shop_orders union all select 1 from public.forge_shop_settings')).rows.length, 0);
});

test('ni un usuario con sesión ni un visitante leen o escriben la tienda', async () => {
  const { db, p, u } = await world();
  await db.query(order, [p, 'W1', 720]);
  await db.query("insert into public.forge_shop_settings (project_id, mp_token_enc) values ($1, 'secreto')", [p]);
  for (const sql of ['select * from public.forge_shop_orders', 'select mp_token_enc from public.forge_shop_settings', "update public.forge_shop_orders set status = 'pagado'"]) {
    assert.equal(await asUser(db, u, () => rejected(db, sql)), true, sql);
    assert.equal(await asAnon(db, () => rejected(db, sql)), true, sql);
  }
  assert.equal(await asAnon(db, () => rejected(db, order, [p, 'W9', 1])), true);
});

test('BX3b (20240182): columnas del almacén; estado solo pendiente/enviado/rechazado; se puede correr dos veces', async () => {
  const { db, p } = await world();
  const mig2 = readFileSync(new URL('../supabase/migrations/20240182000000_forge_shop_fulfillment.sql', import.meta.url), 'utf8');
  await db.query(order, [p, 'W1', 720]);
  await db.exec(mig2);
  await db.exec(mig2);
  const [row] = (await db.query('select fulfillment_status, fulfillment_attempts from public.forge_shop_orders')).rows;
  assert.deepEqual(row, { fulfillment_status: null, fulfillment_attempts: 0 });   // pedidos viejos: no van al almacén
  await db.query("update public.forge_shop_orders set fulfillment_status = 'pendiente', fulfillment_next_at = now()");
  await db.query("update public.forge_shop_orders set fulfillment_status = 'enviado', fulfillment_ref = 'W1'");
  assert.equal(await rejected(db, "update public.forge_shop_orders set fulfillment_status = 'perdido'"), true);
  assert.equal(await rejected(db, 'update public.forge_shop_orders set fulfillment_attempts = -1'), true);
  assert.equal(await rejected(db, "update public.forge_shop_orders set fulfillment_error = repeat('x', 301)"), true);
});

test('BX3b-C (20240183): max_qty 50 por defecto, solo 1–999; se puede correr dos veces', async () => {
  const { db, p } = await world();
  const mig3 = readFileSync(new URL('../supabase/migrations/20240183000000_forge_shop_max_qty.sql', import.meta.url), 'utf8');
  await db.query("insert into public.forge_shop_settings (project_id, catalog, shipping_fee) values ($1, '[]', 0)", [p]);
  await db.exec(mig3);
  await db.exec(mig3);
  assert.equal((await db.query('select max_qty from public.forge_shop_settings')).rows[0].max_qty, 50);
  await db.query('update public.forge_shop_settings set max_qty = 999');
  for (const v of [0, 1000]) assert.equal(await rejected(db, `update public.forge_shop_settings set max_qty = ${v}`), true, String(v));
});

test('BX4 (20240184): canceled_at vacío en los pedidos que ya existen; se puede correr dos veces', async () => {
  const { db, p } = await world();
  const mig4 = readFileSync(new URL('../supabase/migrations/20240184000000_forge_shop_canceled.sql', import.meta.url), 'utf8');
  await db.query(order, [p, 'W1', 720]);
  await db.exec(mig4);
  await db.exec(mig4);
  assert.equal((await db.query('select canceled_at from public.forge_shop_orders')).rows[0].canceled_at, null);
  await db.query('update public.forge_shop_orders set canceled_at = now()');
});

test('TG1 (20240185): las tiendas de hoy siguen con Mercado Pago; solo mercadopago/stripe; se puede correr dos veces', async () => {
  const { db, p } = await world();
  const mig5 = readFileSync(new URL('../supabase/migrations/20240185000000_forge_shop_stripe.sql', import.meta.url), 'utf8');
  await db.query("insert into public.forge_shop_settings (project_id, catalog, shipping_fee) values ($1, '[]', 0)", [p]);
  await db.query(order, [p, 'W1', 720]);
  await db.exec(mig5);
  await db.exec(mig5);
  assert.equal((await db.query('select provider from public.forge_shop_settings')).rows[0].provider, 'mercadopago');
  assert.equal((await db.query('select pay_provider from public.forge_shop_orders')).rows[0].pay_provider, null);
  await db.query("update public.forge_shop_settings set provider = 'stripe', stripe_key_enc = 'x', stripe_account = 'S-PI-C'");
  await db.query("update public.forge_shop_orders set pay_provider = 'stripe', stripe_session_id = 'cs_test_1'");
  assert.equal(await rejected(db, "update public.forge_shop_settings set provider = 'paypal'"), true);
  assert.equal(await rejected(db, "update public.forge_shop_orders set pay_provider = 'paypal'"), true);
});

test('TG2 (20240186): las tiendas de hoy siguen con almacén; solo biubox/ninguno; se puede correr dos veces', async () => {
  const { db, p } = await world();
  const mig6 = readFileSync(new URL('../supabase/migrations/20240186000000_forge_shop_delivery.sql', import.meta.url), 'utf8');
  await db.query("insert into public.forge_shop_settings (project_id, catalog, shipping_fee) values ($1, '[]', 0)", [p]);
  await db.query(order, [p, 'W1', 720]);
  await db.exec(mig6);
  await db.exec(mig6);
  assert.equal((await db.query('select delivery from public.forge_shop_settings')).rows[0].delivery, 'biubox');
  assert.equal((await db.query('select delivery from public.forge_shop_orders')).rows[0].delivery, null);
  await db.query("update public.forge_shop_settings set delivery = 'ninguno'");
  await db.query("update public.forge_shop_orders set delivery = 'ninguno'");
  assert.equal(await rejected(db, "update public.forge_shop_settings set delivery = 'dron'"), true);
});

test('RT1 (20240187): enlace de rastreo opcional, solo https y corto; se puede correr dos veces', async () => {
  const { db, p } = await world();
  const mig7 = readFileSync(new URL('../supabase/migrations/20240187000000_forge_shop_tracking.sql', import.meta.url), 'utf8');
  await db.query(order, [p, 'W1', 720]);
  await db.exec(mig7);
  await db.exec(mig7);
  assert.equal((await db.query('select tracking_url from public.forge_shop_orders')).rows[0].tracking_url, null);
  await db.query("update public.forge_shop_orders set tracking_url = 'https://fulfillment.biubox.io/pub/abc'");
  assert.equal(await rejected(db, "update public.forge_shop_orders set tracking_url = 'javascript:alert(1)'"), true);
  assert.equal(await rejected(db, `update public.forge_shop_orders set tracking_url = 'https://x.io/${'a'.repeat(600)}'`), true);
});
