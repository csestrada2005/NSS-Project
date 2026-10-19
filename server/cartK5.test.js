import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { CART_TSX, CHECKOUT_TS, CART_TSX_PATH, CHECKOUT_PATH, cartRequested, cartOfferApplies } from '../src/utils/cart.js';
import { buildSiteData, renderSiteTs, cleanSiteData, withSiteData, siteDataFiles, shippingStated, verifiedChatFacts, SITE_JSON } from '../src/utils/siteData.js';
import { renderCatalogTs, EMPTY_EXAMPLES_TS, CATALOG_TS, cleanProducts } from '../src/utils/catalog.js';
import { verifyProductOps, applyProductOps } from '../src/utils/catalogChat.js';
import { allowedInfra } from '../src/utils/infraLock.js';

// K5 (2026-10-18, Samuel): carrito de pedidos por WhatsApp, sin base de datos.

const data = cleanSiteData({
  ...buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' }),
  whatsapp: '222 123 4567',
  address: { street: null, city: 'Puebla', country: 'México' },
  products: [
    { name: 'Concha', price: '$15', variants: [{ name: 'Vainilla' }, { name: 'Chocolate', price: '18' }] },
    { name: 'Pan de caja', price: null },
  ],
  shipping: { cost: '40', freeFrom: '300' },
  cart: 'yes',
});

function typecheck(usage) {
  const repo = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  const root = join(repo, 'node_modules', `.cart-typecheck-${process.pid}`);
  try {
    const write = (rel, content) => {
      const p = join(root, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return p;
    };
    const files = [
      write(CART_TSX_PATH, CART_TSX),
      write(CHECKOUT_PATH, CHECKOUT_TS),
      write('src/data/site.ts', renderSiteTs(data)),
      write(CATALOG_TS, renderCatalogTs(data)),
      write('src/data/catalog.examples.ts', EMPTY_EXAMPLES_TS),
      write('src/components/ui/button.tsx', "export const buttonVariants = (_o: { variant?: string; size?: string }) => '';\n"),
      write('src/lib/utils.ts', 'export const cn = (...a: unknown[]) => a.filter(Boolean).join(" ");\n'),
      write('src/usage.tsx', usage),
    ];
    const program = ts.createProgram(files, {
      jsx: ts.JsxEmit.ReactJSX, strict: true, noEmit: true, skipLibCheck: true,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2020, lib: ['lib.dom.d.ts', 'lib.es2020.d.ts'], types: [], esModuleInterop: true,
      baseUrl: root, paths: { '@/*': ['./src/*'] },
    });
    return ts.getPreEmitDiagnostics(program).map((d) =>
      `${d.file ? d.file.fileName.slice(root.length) : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('Cart.tsx y checkout.ts compilan con TypeScript estricto contra site.ts y catalog.ts reales', () => {
  const usage = [
    "import type { ReactElement } from 'react';",
    "import { useCatalog } from './data/catalog';",
    "import { AddToCart } from './components/Cart';",
    'export function Menu(): ReactElement {',
    '  const { products, formatPrice } = useCatalog();',
    '  return <div>{products.map((p) => <article key={p.id}><h3>{p.name}</h3><p>{formatPrice(p.price)}</p>',
    '    <AddToCart product={p} className="mt-2" style={{ width: "100%" }} aria-label={p.name} data-x="1" /></article>)}</div>;',
    '}',
  ].join('\n');
  assert.deepEqual(typecheck(usage), []);
});

test('el destino vive aparte del carrito: Cart.tsx sólo conoce checkout.{label,missing,note,submit}', () => {
  assert.match(CART_TSX, /from '@\/data\/checkout'/);
  assert.doesNotMatch(CART_TSX, /wa\.me|siteLinks|whatsapp/i);
  assert.match(CHECKOUT_TS, /siteLinks\.whatsapp/);
  // Sin base, sin red, sin cobro.
  for (const src of [CART_TSX, CHECKOUT_TS]) assert.doesNotMatch(src, /supabase|fetch\(|stripe|mercado/i);
  // El carrito guarda ids y cantidades; el precio sale siempre del catálogo.
  assert.match(CART_TSX, /productById\(l\.id\)/);
  assert.match(CART_TSX, /unitPrice\(p, l\.variant\)/);
});

test('catalog.ts lleva variantes, envío y productById', () => {
  const src = renderCatalogTs(data);
  assert.match(src, /variants: \[\{"name":"Vainilla","price":null\},\{"name":"Chocolate","price":18\}\]/);
  assert.match(src, /export const SHIPPING: .* = \{"cost":40,"freeFrom":300\};/);
  assert.match(renderCatalogTs({ ...data, shipping: undefined }), /export const SHIPPING: .* = null;/);
  assert.match(src, /export function productById/);
});

test('cartRequested: carrito + WhatsApp; quitarlo no cuenta', () => {
  assert.ok(cartRequested('Sí, agrega el carrito para recibir pedidos por WhatsApp'));
  assert.ok(cartRequested('Yes, add the cart to receive orders on WhatsApp'));
  assert.ok(!cartRequested('agrega un carrito'));
  assert.ok(!cartRequested('quita el carrito de WhatsApp'));
});

test('cartOfferApplies: una vez por proyecto y sólo con un precio real', () => {
  assert.ok(cartOfferApplies({ products: [{ name: 'Concha', price: 15 }] }));
  assert.ok(cartOfferApplies({ products: [{ name: 'Concha', price: null, variants: [{ name: 'Grande', price: 80 }] }] }));
  assert.ok(!cartOfferApplies({ products: [{ name: 'Concha', price: null }] }));
  assert.ok(!cartOfferApplies({ products: [{ name: 'Concha', price: 15 }], cart: 'offered' }));
  assert.ok(!cartOfferApplies({ products: [] }));
});

test('candado de infraestructura: el carrito por WhatsApp no pide base ni cobro; pagar con tarjeta sí', () => {
  const msg = 'Sí, agrega el carrito para recibir pedidos por WhatsApp';
  const v = allowedInfra({ request: msg, claims: [
    { kind: 'payments', quote: 'el carrito para recibir pedidos por WhatsApp' },
    { kind: 'data', quote: 'recibir pedidos por WhatsApp' },
  ] });
  assert.equal(v.allowed.size, 0);
  assert.deepEqual(v.rejected.map((r) => r.reason), ['whatsapp', 'whatsapp']);
  const pay = 'quiero que paguen con tarjeta y luego me avisen por WhatsApp';
  assert.ok(allowedInfra({ request: pay, claims: [{ kind: 'payments', quote: 'paguen con tarjeta y luego me avisen por WhatsApp' }] }).allowed.has('payments'));
});

test('variantes por chat: sólo las dichas, precio sólo si está tal cual; se suman sin borrar', () => {
  const products = cleanProducts([{ name: 'Concha', price: 15, variants: [{ name: 'Vainilla' }] }]);
  const msg = 'la concha también de chocolate y fresa';
  const v = verifyProductOps(msg, [{ op: 'edit', match: 'concha', variants: [{ name: 'Chocolate', price: '$20' }, { name: 'Fresa' }, { name: 'Nuez' }] }], products);
  assert.deepEqual(v.ops[0].variants, [{ name: 'Chocolate', price: null }, { name: 'Fresa', price: null }]);
  const { products: next } = applyProductOps(products, v.ops);
  assert.deepEqual(next[0].variants.map((x) => x.name), ['Vainilla', 'Chocolate', 'Fresa']);
  const r = verifyProductOps('quita el sabor vainilla de la concha', [{ op: 'edit', match: 'concha', remove_variants: ['Vainilla'] }], next);
  assert.deepEqual(applyProductOps(next, r.ops).products[0].variants.map((x) => x.name), ['Chocolate', 'Fresa']);
});

test('envío por chat: montos tal cual, "gratis" escrito, "se confirma" escrito', () => {
  assert.deepEqual(shippingStated('el envío cuesta $40, gratis desde $300', { cost: '$40', free_from: '$300' }), { cost: 40, freeFrom: 300 });
  assert.deepEqual(shippingStated('envío gratis', { cost: 0 }), { cost: 0, freeFrom: null });
  assert.deepEqual(shippingStated('el envío se confirma por WhatsApp', { confirm: true }), { cost: null, freeFrom: null });
  assert.equal(shippingStated('el envío cuesta $40', { cost: '$50' }), null);
  assert.equal(shippingStated('cuesta $40', { cost: '$40' }), null);
  assert.equal(shippingStated('el envío cuesta $40', { cost: 0 }), null);
  const facts = verifiedChatFacts('el envío cuesta $40', { shipping: { cost: '$40' } });
  assert.deepEqual(facts, [{ field: 'shipping', value: { cost: 40, freeFrom: null } }]);
});

test('Cart.tsx y checkout.ts son de Wyrd: con cart=yes se regeneran y lo que escriba la IA se descarta', () => {
  const original = new Map([...siteDataFiles(data)]);
  const modified = new Map([[CART_TSX_PATH, '// mi carrito'], [CHECKOUT_PATH, CHECKOUT_TS]]);
  const { files, discarded } = withSiteData(modified, original);
  assert.equal(files.get(CART_TSX_PATH), CART_TSX);
  assert.deepEqual(discarded, [CART_TSX_PATH]);
  // Sin el "sí", no existen.
  const without = siteDataFiles({ ...data, cart: 'offered' });
  assert.ok(!without.has(CART_TSX_PATH) && !without.has(CHECKOUT_PATH));
  assert.equal(JSON.parse(without.get(SITE_JSON)).cart, 'offered');
});

test('un sitio con el carrito compila con el compilador real del preview', async () => {
  const { compileFiles } = await import('./compiler.js');
  const main = "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\n" +
    "ReactDOM.createRoot(document.getElementById('root')).render(<App />);\n";
  const app = [
    "import { useCatalog } from '@/data/catalog';",
    "import { AddToCart } from '@/components/Cart';",
    'export default function App() {',
    '  const { products } = useCatalog();',
    '  return <main>{products.map((p) => <article key={p.id}><h3>{p.name}</h3><AddToCart product={p} /></article>)}</main>;',
    '}',
  ].join('\n');
  const files = Object.fromEntries([
    ...siteDataFiles(data, { withExamples: true }),
    ['src/components/ui/button.tsx', "export const buttonVariants = (_o: { variant?: string; size?: string }) => '';\n"],
    ['src/lib/utils.ts', 'export const cn = (...a: unknown[]) => a.filter(Boolean).join(" ");\n'],
    ['src/main.tsx', main], ['src/App.tsx', app],
  ]);
  const result = await compileFiles(files);
  assert.equal(result.error, undefined, result.error);
});

test('el texto del carrito ("Envío", "Gratis", "Enviar pedido") no cuenta como afirmación inventada', async () => {
  const { publishedClaims } = await import('../src/utils/siteData.js');
  const { lintFiles } = await import('../src/utils/directionLint.js');
  const files = new Map([[CART_TSX_PATH, CART_TSX], [CHECKOUT_PATH, CHECKOUT_TS]]);
  assert.deepEqual(publishedClaims(files, { ...data, stated: [] }), []);
  // Ni la revisión de la generación (ninguna regla mira esos dos archivos).
  const project = new Map([['DESIGN.md', '- **Art direction:** soft-organic@1\n'], ...siteDataFiles({ ...data, stated: [] })]);
  const hits = lintFiles(project).violations.filter((v) => v.path === CART_TSX_PATH || v.path === CHECKOUT_PATH);
  assert.deepEqual(hits, []);
});

test('"Haz el sitio… vendemos conchas" no es un mensaje de sólo productos', async () => {
  const { productsOnlyMessage } = await import('../src/utils/catalogChat.js');
  assert.equal(productsOnlyMessage('Haz el sitio de mi panadería. Vendemos conchas a $15'), false);
  assert.equal(productsOnlyMessage('mi página web: vendemos conchas'), false);
  assert.equal(productsOnlyMessage('agrega la concha a $15'), true);
});

test('moneda escrita (2026-10-19): símbolo junto a un monto; manda sobre el país; sin nada, el país', async () => {
  const { currencyStated, currencyOf, formatMoney } = await import('../src/utils/catalog.js');
  assert.equal(currencyStated('conchas a $15'), '$');
  assert.equal(currencyStated('15 pesos'), '$');
  assert.equal(currencyStated('cuesta 4,50 €'), '€');
  assert.equal(currencyStated('20 euros'), '€');
  assert.equal(currencyStated('vendemos pan en Puebla'), null);
  assert.equal(currencyStated('Europa'), null);
  assert.deepEqual(currencyOf({ currency: '$', address: { country: null } }), { symbol: '$', locale: 'es' });
  assert.equal(currencyOf({ address: { country: 'España' } }).symbol, '€');
  assert.equal(currencyOf({ currency: '$', address: { country: 'España' } }).symbol, '$');
  assert.equal(currencyOf({ address: { country: null } }), null);
  assert.equal(formatMoney(40, null, '$'), '$40');
  assert.match(renderCatalogTs({ ...data, currency: '€' }), /symbol: "€"/);
});
