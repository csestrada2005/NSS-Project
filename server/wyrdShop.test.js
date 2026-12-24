import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTools, shopSystemText, systemPrompt } from './staticEdit.js';
import { recipeText } from './staticRecipes/index.js';

// TG3: la IA del editor arma la tienda de un sitio SIN base con la receta wyrd-shop y guarda los productos con shop_catalog.
test('shop_catalog solo con la tienda encendida; el texto SHOP dice script, si cobra y los productos (nunca llaves)', () => {
  assert.ok(!buildTools({}).some((t) => t.name === 'shop_catalog'));
  const t = buildTools({ shopOn: true }).find((x) => x.name === 'shop_catalog');
  assert.deepEqual(t.input_schema.properties.products.items.required, ['id', 'name', 'price']);
  const txt = shopSystemText('p-1', { connected: true, provider: 'stripe', delivery: 'ninguno', catalog: [{ id: 'gummy', name: 'Gummy', price: 720, sku: 'X' }], shippingFee: 150 }, 'https://w.app/api/public/shop/tienda.js');
  assert.match(txt, /<script src="https:\/\/w\.app\/api\/public\/shop\/tienda\.js" data-tienda="p-1"><\/script>/);
  assert.match(txt, /charging with Stripe/);
  assert.match(txt, /no shipping \(do not ask for an address\)/);
  assert.match(txt, /gummy "Gummy" \$720/);
  assert.match(shopSystemText('p', { connected: false, catalog: [] }, 'u'), /NOT charging yet.*Products in Ajustes → Tienda: none yet/);
  assert.match(shopSystemText('p', null, 'u'), /Status: unknown/);
});

test('sin base: el editor ya no niega una tienda cuando la tienda de Wyrd está encendida', () => {
  assert.match(systemPrompt(false, { dbOn: true, dbReady: false, services: { shopOn: true } }), /EXCEPTION: an online shop with cart and card payment DOES work without a database/);
  assert.doesNotMatch(systemPrompt(false, { dbOn: true, dbReady: false, services: {} }), /EXCEPTION: an online shop/);
});

test('recetas: store-cart-orders manda a wyrd-shop sin base; wyrd-shop usa WyrdTienda y nunca precios del navegador', () => {
  assert.match(recipeText('store-cart-orders'), /call recipe \{ name: "wyrd-shop" \}/);
  const r = recipeText('wyrd-shop');
  for (const must of [/shop_catalog/, /data-wyrd-producto/, /data-wyrd-comprar/, /WyrdTienda\.pagar/, /WyrdTienda\.regreso/, /WyrdTienda\.entrega === "biubox"/, /WyrdTienda\.disponible/, /never change the site's design/]) assert.match(r, must);
  assert.match(r, /NEVER: payment code, keys, prices or totals sent from the browser/);
});

import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// El script del sitio en un navegador de mentira: stock → entrega; pagar lleva a la página de pago o da el mensaje; en el recuadro no crea pedido.
function browser({ framed = false, search = '', answers = {} } = {}) {
  const posts = [];
  const self = {};
  const win = { self, location: { href: 'https://spic.mx/carrito.html', search }, requestAnimationFrame: (f) => f() };
  win.top = framed ? {} : self;
  Object.assign(self, win);
  const el = () => ({ setAttribute() {}, appendChild() {}, textContent: '' });
  const ctx = {
    window: self, location: win.location, URL, URLSearchParams, setTimeout: (f) => f(), Promise,
    document: { currentScript: { getAttribute: () => '11111111-2222-3333-4444-555555555555', src: 'https://nebustudio.app/api/public/shop/tienda.js' }, createElement: el, head: el(), documentElement: {}, querySelectorAll: () => [] },
    MutationObserver: class { observe() {} },
    requestAnimationFrame: (f) => f(),
    fetch: async (url, o) => {
      const action = url.split('/').pop();
      if (o?.method === 'POST') posts.push({ action, body: JSON.parse(o.body) });
      const a = answers[action] ?? { ok: true, j: {} };
      const j = typeof a.j === 'function' ? a.j() : a.j;
      return { ok: a.ok, json: async () => j };
    },
  };
  vm.runInNewContext(readFileSync(new URL('./wyrdTienda.client.js', import.meta.url), 'utf8'), ctx);
  return { T: self.WyrdTienda, posts, loc: win.location };
}

test('tienda.js: pagar va a la página de pago; errores en español; dentro del recuadro no crea pedido; regreso pregunta hasta 4 veces', async () => {
  const ok = browser({ answers: { stock: { ok: true, j: { enabled: true, tracked: false, stock: {}, low: 10, delivery: 'ninguno' } }, checkout: { ok: true, j: { url: 'https://mp.test/pay', number: 'W-1' } } } });
  await ok.T.listo;
  assert.equal(ok.T.entrega, 'ninguno');
  assert.equal(ok.T.disponible('x'), Infinity);
  await ok.T.pagar([{ id: 'gummy', qty: '2', price: 1 }], { name: 'Ana' }, { ok: '/gracias.html' });
  assert.equal(ok.loc.href, 'https://mp.test/pay');
  assert.deepEqual(ok.posts[0], { action: 'checkout', body: { items: [{ id: 'gummy', qty: 2 }], buyer: { name: 'Ana' }, ok: '/gracias.html' } });   // nunca el precio
  const bad = browser({ answers: { checkout: { ok: false, j: { error: 'Solo quedan 3 de Gummy' } } } });
  await assert.rejects(bad.T.pagar([{ id: 'g', qty: 5 }], {}), /Solo quedan 3 de Gummy/);
  const framed = browser({ framed: true });
  await assert.rejects(framed.T.pagar([{ id: 'g', qty: 1 }], {}), /Ábrelo en su pestaña/);
  assert.equal(framed.posts.length, 0);
  assert.equal(await browser().T.regreso(), null);
  let n = 0;
  const back = browser({ search: '?wyrd_pedido=abc', answers: { confirm: { ok: true, j: () => ({ paid: ++n === 3, number: 'W-9' }) } } });
  assert.deepEqual(JSON.parse(JSON.stringify(await back.T.regreso())), { paid: true, number: 'W-9' });   // viene de otro «navegador» (vm)
  assert.equal(back.posts.filter((p) => p.action === 'confirm').length, 3);
});
