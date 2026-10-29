import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestTastePalettes, moodScores } from '../src/utils/tastePalettes.js';
import PALETTES from '../src/data/taste/palettes.js';

test('6D-L1: siempre 3 paletas distintas, con la forma que espera la pantalla de colores', () => {
  for (const prompt of ['Pizzería en Puebla', 'abogados laborales', 'xyzzy']) {
    const r = suggestTastePalettes(prompt, 3);
    assert.equal(r.length, 3);
    assert.equal(new Set(r.map((p) => p.productType)).size, 3);
    for (const p of r) for (const k of ['primary', 'secondary', 'accent', 'background', 'foreground', 'muted']) assert.match(p.colors[k], /^#[0-9a-f]{6}$/i);
  }
  assert.deepEqual(suggestTastePalettes('   '), []);
});

test('6D-L1: el ánimo del pedido manda y dos corridas distintas varían', () => {
  assert.ok(moodScores('Panadería artesanal en Oaxaca').earth >= 2);
  const tags = new Set(suggestTastePalettes('Panadería artesanal', 3, () => 0).flatMap((p) => PALETTES.find((x) => x.name === p.productType).tags));
  assert.ok(tags.has('earth'));
  const seq = (step) => { let i = 0; return () => ((i++ * step) % 97) / 97; };
  const a = suggestTastePalettes('Pizzería en Puebla', 3, seq(13)).map((p) => p.productType).join();
  const b = suggestTastePalettes('Pizzería en Puebla', 3, seq(31)).map((p) => p.productType).join();
  assert.notEqual(a, b);
});

test('6D-L1: ninguna paleta usa el rojo de restaurantes de UI/UX Pro Max', () => {
  assert.ok(!JSON.stringify(PALETTES).toLowerCase().includes('#dc2626'));
});
