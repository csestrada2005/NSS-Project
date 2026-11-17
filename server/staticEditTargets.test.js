import test from 'node:test';
import assert from 'node:assert/strict';
import { targetsNote } from './staticEdit.js';
import { PROBE_SCRIPT } from './sitePreviewProbe.js';

const files = new Map([
  ['index.html', '<html>\n<body>\n<button class="cta">Arma tu pedido</button>\n<div id="lista"></div>\n</body></html>'],
  ['data.js', 'const P = [{ name: "Taco al pastor" }];'],
]);

test('targetsNote: sin elementos válidos no hay bloque', () => {
  assert.equal(targetsNote(undefined, files), '');
  assert.equal(targetsNote([{ tag: 'X<script>' }, 5, null], files), '');
});

test('targetsNote: lo que está en el HTML trae archivo y línea; lo que dibuja un script lo dice', () => {
  const n = targetsNote([
    { tag: 'button', text: 'Arma tu pedido', path: '/', selector: 'button:nth-of-type(1)', html: '<button data-wyrd-ref="4">Arma tu pedido</button>' },
    { tag: 'h3', text: 'Taco al pastor', path: '/' },
  ], files);
  assert.match(n, /untrusted/);
  assert.match(n, /Found in the site's HTML: index\.html, near line 3/);
  assert.doesNotMatch(n, /data-wyrd-ref/);
  assert.match(n, /NOT found in the site's \.html files.*search_files/);
});

test('targetsNote: máximo 3 y texto recortado a 120', () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ tag: 'p', text: 'z'.repeat(500) + i }));
  const n = targetsNote(many, files);
  assert.equal((n.match(/^\d\. </gm) || []).length, 3);
  assert.ok(!n.includes('z'.repeat(121)));
});

test('sonda: modo señalar no manda el valor de los campos y se apaga con Escape', () => {
  assert.match(PROBE_SCRIPT, /select-start/);
  assert.match(PROBE_SCRIPT, /removeAttribute\('value'\)/);
  assert.match(PROBE_SCRIPT, /e\.key === 'Escape'\) \{ pickEnd\(\)/);
});
