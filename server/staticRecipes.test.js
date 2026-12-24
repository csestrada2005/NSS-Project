import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECIPES, RECIPES_TEXT, RECIPE_MAX_BYTES, recipeText } from './staticRecipes/index.js';
import { planDbChange } from './staticDbChange.js';
import { whatsappSystemText } from './siteWhatsapp.js';
import { PIXEL_ID } from './staticRecipes/meta-pixel.js';

// WN5: si un validador de la base cambia (nombres, tipos, modos, administradores), las tablas de las recetas dejan de pasar y esto falla.
test('cada receta carga, pesa ≤ 6 KB, lleva la regla fija y sus tablas pasan por el validador real en un sitio vacío', () => {
  assert.deepEqual([...RECIPES.keys()], ['store-cart-orders', 'wyrd-shop', 'whatsapp-order', 'booking', 'loyalty-stamps', 'accounts-area', 'contact-form', 'meta-pixel']);
  for (const [name, r] of RECIPES) {
    const text = recipeText(name);
    assert.ok(Buffer.byteLength(text, 'utf8') <= RECIPE_MAX_BYTES, `${name}: ${Buffer.byteLength(text, 'utf8')} bytes`);
    assert.match(text, /NOTAS\.md/);
    assert.match(text, /never change the site's design/);
    assert.match(RECIPES_TEXT, new RegExp(`- ${name}: `));
    for (const change of r.changes) {
      const p = planDbChange(change, []);
      assert.deepEqual(p.errors, [], `${name}: ${p.errors.join(' | ')}`);
      assert.ok(text.includes(JSON.stringify(change.create_tables[0].columns[0])) || r.name === 'store-cart-orders', `${name}: el texto lleva las columnas que se validan`);
    }
  }
  assert.equal(recipeText('nope'), null);
});

test('whatsapp-order usa la misma tabla que el bloque WHATSAPP (si una cambia sin la otra, falla)', () => {
  const t = RECIPES.get('whatsapp-order').changes[0].create_tables[0];
  const wa = whatsappSystemText('+525512345678', { dbReady: true });
  assert.match(wa, new RegExp(`inbox table ${t.name}`));
  for (const c of t.columns) assert.match(wa, new RegExp(`${c.name} ${c.type}${c.required ? ' required' : ''}`));
});

test('meta-pixel: el ID se valida (15 o 16 dígitos) y la receta no crea tablas', () => {
  assert.ok(PIXEL_ID.test('123456789012345') && PIXEL_ID.test('1234567890123456'));
  assert.ok(!PIXEL_ID.test('12345') && !PIXEL_ID.test('12345678901234a'));
  assert.deepEqual(RECIPES.get('meta-pixel').changes, []);
});
