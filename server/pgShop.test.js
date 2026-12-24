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
