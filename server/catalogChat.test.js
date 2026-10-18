import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyProductOps, applyProductOps, findProduct } from '../src/utils/catalogChat.js';
import { cleanProducts } from '../src/utils/catalog.js';

// K4b (2026-10-18, Samuel): el chat hace lo del formulario, con el candado.

const P = cleanProducts([
  { name: 'Concha de vainilla', price: 12 },
  { name: 'Concha de chocolate', price: 12 },
  { name: 'Hogaza', price: 80 },
  { name: 'Pan de campo' },
]);

test('agregar: sólo lo que está escrito; nada inventado', () => {
  const msg = 'Mis panes son concha, hogaza de centeno a $95 y pan de muerto';
  const v = verifyProductOps(msg, [
    { op: 'add', name: 'Concha' },
    { op: 'add', name: 'Hogaza de centeno', price: '$95' },
    { op: 'add', name: 'Pan de muerto', description: 'Tradicional de temporada' }, // descripción inventada
    { op: 'add', name: 'Bolillo' }, // no está en el mensaje
  ], []);
  assert.deepEqual(v.ops, [
    { op: 'add', name: 'Concha' },
    { op: 'add', name: 'Hogaza de centeno', price: 95 },
    { op: 'add', name: 'Pan de muerto' },
  ]);
});

test('editar precio y nombre; categoría; quitar; reordenar', () => {
  const ops = (msg, raw) => verifyProductOps(msg, raw, P).ops;
  assert.deepEqual(ops('cambia el precio de la hogaza a $15', [{ op: 'edit', match: 'hogaza', price: '$15' }]), [{ op: 'edit', id: 'hogaza', price: 15 }]);
  assert.deepEqual(ops('la hogaza ahora se llama hogaza de centeno', [{ op: 'edit', match: 'hogaza', name: 'hogaza de centeno' }]), [{ op: 'edit', id: 'hogaza', name: 'hogaza de centeno' }]);
  assert.deepEqual(ops('la concha de vainilla va en pan dulce', [{ op: 'edit', match: 'concha de vainilla', category: 'pan dulce' }]), [{ op: 'edit', id: 'concha-de-vainilla', category: 'pan dulce' }]);
  assert.deepEqual(ops('quita el pan de campo', [{ op: 'remove', match: 'pan de campo' }]), [{ op: 'remove', id: 'pan-de-campo' }]);
  assert.deepEqual(ops('pon la hogaza primero', [{ op: 'move', match: 'hogaza', to: 'first' }]), [{ op: 'move', id: 'hogaza', to: 'first' }]);
  // Un precio que el mensaje no trae no se guarda.
  assert.deepEqual(ops('cambia el precio de la hogaza', [{ op: 'edit', match: 'hogaza', price: 20 }]), []);
});

test('ambigüedad: "la concha" con dos conchas pregunta en vez de adivinar', () => {
  const v = verifyProductOps('cambia el precio de la concha a $15', [{ op: 'edit', match: 'concha', price: '$15' }], P);
  assert.deepEqual(v.ops, []);
  assert.deepEqual(v.ambiguous, [{ match: 'concha', names: ['Concha de vainilla', 'Concha de chocolate'] }]);
  assert.equal(findProduct(P, 'concha de chocolate').product.id, 'concha-de-chocolate');
});

test('foto adjunta: sólo con imagen; y descripciones sólo si se piden', () => {
  assert.deepEqual(verifyProductOps('usa esta foto para la hogaza', [{ op: 'photo', match: 'hogaza' }], P, { photoUrl: 'https://cdn/h.jpg' }).ops,
    [{ op: 'photo', id: 'hogaza', photo: 'https://cdn/h.jpg' }]);
  assert.deepEqual(verifyProductOps('usa esta foto para la hogaza', [{ op: 'photo', match: 'hogaza' }], P).ops, []);
  assert.deepEqual(verifyProductOps('escríbeme descripciones para mis productos', [{ op: 'describe' }], P).describe, P.map((p) => p.id));
  assert.deepEqual(verifyProductOps('escribe la descripción de la hogaza', [{ op: 'describe', match: 'hogaza' }], P).describe, ['hogaza']);
  assert.equal(verifyProductOps('mis panes son buenos', [{ op: 'describe' }], P).describe, null);
});

test('aplicar: agrega sin duplicar, edita, quita, mueve y la foto propia reemplaza la ilustrativa', () => {
  const withIll = P.map((p) => ({ ...p, illustration: { src: 'https://img/x', alt: 'x' } }));
  const { products, changes } = applyProductOps(withIll, [
    { op: 'add', name: 'Bolillo', price: 3 },
    { op: 'add', name: 'hogaza' }, // ya existe
    { op: 'edit', id: 'hogaza', price: 15 },
    { op: 'remove', id: 'pan-de-campo' },
    { op: 'move', id: 'hogaza', to: 'first' },
    { op: 'photo', id: 'concha-de-vainilla', photo: 'https://cdn/c.jpg' },
  ]);
  assert.deepEqual(products.map((p) => p.name), ['Hogaza', 'Concha de vainilla', 'Concha de chocolate', 'Bolillo']);
  assert.equal(products[0].price, 15);
  assert.equal(products[1].photo, 'https://cdn/c.jpg');
  assert.equal(products[1].illustration, undefined);
  assert.deepEqual(changes.map((c) => c.op), ['add', 'edit', 'remove', 'move', 'photo']);
});

test('sólo productos (sin IA): no se genera; con palabras de diseño o pregunta, sí', async () => {
  const { productsOnlyMessage } = await import('../src/utils/catalogChat.js');
  assert.equal(productsOnlyMessage('quita el pan de campo'), true);
  assert.equal(productsOnlyMessage('cambia el precio de la concha a $15'), true);
  assert.equal(productsOnlyMessage('agrega la concha y haz más grande la sección de productos'), false);
  assert.equal(productsOnlyMessage('¿puedes quitar el pan de campo?'), false);
});

test('Deshacer de productos: vuelve a la lista anterior sólo si nadie la cambió después', async () => {
  const { undoFacts, buildSiteData } = await import('../src/utils/siteData.js');
  const before = P;
  const after = applyProductOps(P, [{ op: 'remove', id: 'pan-de-campo' }]).products;
  const data = { ...buildSiteData({ name: 'x', tagline: 't', lang: 'es' }), products: after };
  const saved = [{ field: 'products', value: after, previous: before, wasNotApplicable: false }];
  assert.deepEqual(undoFacts(data, saved).data.products, before);
  const changedLater = { ...data, products: applyProductOps(after, [{ op: 'add', name: 'Bolillo' }]).products };
  assert.deepEqual(undoFacts(changedLater, saved).restored, []);
});

test('"sí" justo después del ofrecimiento de descripciones = pedido explícito; un "sí" suelto no', async () => {
  const { isAffirmative } = await import('../src/utils/catalogChat.js');
  assert.equal(isAffirmative('Sí'), true);
  assert.equal(isAffirmative('¡claro, por favor!'), true);
  assert.equal(isAffirmative('no gracias'), false);
  assert.deepEqual(verifyProductOps('sí', [{ op: 'describe' }], P, { describeOffered: true }).describe, P.map((p) => p.id));
  assert.equal(verifyProductOps('sí', [{ op: 'describe' }], P).describe, null);
});

test('respuesta corta a la pregunta abierta (2026-10-18): sí / no / pedido', async () => {
  const { shortReply } = await import('../src/utils/catalogChat.js');
  for (const t of ['si', 'Sí', '¡claro!', 'sí, por favor', 'ok', 'dale']) assert.equal(shortReply(t), 'yes', t);
  for (const t of ['no', 'No, gracias', 'ahorita no', 'mejor no', 'nel']) assert.equal(shortReply(t), 'no', t);
  for (const t of ['sí, y además cambia el color del menú', 'el teléfono es 222 123 4567', 'nosotros hacemos pan', '']) {
    assert.equal(shortReply(t), null, t);
  }
});
