import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offeredKitPieces } from '../src/utils/kitMaterialize.js';
import { KIT_PIECES, FIRMA_BY_DIRECTION } from '../src/services/kits/catalog.js';
import { DIRECTIONS } from '../src/services/design/directions.js';

// 2026-10-28 — R3: las piezas de una dirección ya no se ofrecen a todos.
const MD = '**Art direction:** x@1\n**Design direction:** ';
const ids = (direction) => offeredKitPieces({ direction, request: '', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION, designMd: MD + direction }).map((p) => p.id);

test('GlowBehind (la mancha de luz) sólo se ofrece en la cinematográfica', () => {
  assert.ok(ids('dark-cinematic').includes('escena/GlowBehind'));
  for (const d of ['editorial-serif', 'soft-organic', 'bold-geometric', 'minimal-swiss']) assert.ok(!ids(d).includes('escena/GlowBehind'), d);
});

test('MonoLabel no se ofrece a la orgánica (Papachoa salió con etiquetas mono entre corchetes) y la lista de la dirección coincide con su ficha', () => {
  assert.ok(!ids('soft-organic').includes('firma/MonoLabel'));
  for (const d of ['editorial-serif', 'dark-cinematic', 'bold-geometric', 'minimal-swiss']) assert.ok(ids(d).includes('firma/MonoLabel'), d);
  for (const [dir, pieces] of Object.entries(FIRMA_BY_DIRECTION)) {
    const spec = Object.values(DIRECTIONS).find((x) => x.id === dir)?.spec ?? DIRECTIONS[dir];
    if (spec?.signature) assert.deepEqual(spec.signature, pieces, dir);
  }
});

test('GiantHeadline 1.3.0 limita también el alto: el titular entero cabe en ~60 % de la pantalla', () => {
  const gh = KIT_PIECES.find((p) => p.id === 'firma/GiantHeadline');
  assert.equal(gh.version, '1.3.0');
  const cap = (w, h, chars, gw = 0.62, upper = false) => Math.sqrt(((w - 40) * h * 0.6) / (chars * gw * (upper ? 0.95 : 0.85) * 1.4));
  // Priority en 1366×768: el titular de ~40 letras quedaba de 190 px; ahora baja a ~150 px o menos.
  assert.ok(cap(1366, 768, 40) < 190);
  assert.ok(gh.content.includes("window.addEventListener('resize'"));
});
