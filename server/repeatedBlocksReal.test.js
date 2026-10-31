import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectRepeatedBlocks, normalizeForBlocks } from '../src/utils/repeatedBlocks.js';

// E-C2 (2026-10-31): las lecturas REALES que Haiku guardó del folleto y de Servicios (proyecto de la 2.ª generación) vienen en Markdown
// (## títulos, ### etiquetas, **negritas**, ---, «# PRIORITY / AUTO» + «04»), no como texto plano. Antes el detector no veía el molde.
const read = (n) => fs.readFileSync(new URL(`./fixtures/priority/${n}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const AREAS = ['Salud', 'Ahorro, inversión y retiro', 'Auto', 'Vida', 'Hogar'];
const FRASES = ['Poder concentrarte en lo importante', 'Darle dirección a tu futuro', 'Seguir tu camino con dirección', 'Cuidar la continuidad de quienes amas', 'Cuidar el patrimonio que habitas'];

function check(text, name) {
  const [b] = detectRepeatedBlocks([{ name, text }]);
  assert.ok(b, `${name}: no se detectó el molde`);
  assert.equal(b.items.length, 5, name);
  assert.deepEqual(b.items.map((i) => i.titulo), AREAS, name);
  assert.deepEqual(b.items.map((i) => i.frase), FRASES, name);
  assert.deepEqual(b.fields.map((f) => f.key), ['titulo', 'frase', 'herramienta', 'detalle', 'que_cambia_para_ti'], name);
  for (const it of b.items) for (const [k, v] of Object.entries(it)) {
    assert.doesNotMatch(v, /PRIORITY\s*\/|\*\*|^#|---/, `${name}: ${k} trae un encabezado o Markdown: ${v.slice(-40)}`);
    for (const other of b.items) if (other !== it) assert.ok(!v.includes(other.titulo + ' ' + other.frase), `${name}: ${k} contiene el encabezado de otro elemento`);
  }
  return b;
}

test('E-C2: las lecturas reales en Markdown (folleto y Servicios) dan las 5 áreas, con la frase separada y sin «PRIORITY / … 0N»', () => {
  const folleto = check(read('folleto.reading.md'), 'folleto real');
  const servicios = check(read('servicios.reading.md'), 'servicios real');
  assert.equal(folleto.items[4].que_cambia_para_ti, 'Sabes qué cuidas y qué queda fuera.');
  assert.equal(servicios.items[0].herramienta, 'seguro de gastos médicos mayores.');
  assert.equal(detectRepeatedBlocks([{ name: 'F', text: read('folleto.reading.md') }, { name: 'S', text: read('servicios.reading.md') }])[0].name, 'Áreas');
});

test('E-C2: el folleto con 3 renglones vacíos entre párrafos', () => {
  const text = read('folleto.txt').replace(/\n\n/g, '\n\n\n\n');
  check(text, 'folleto con renglones vacíos de más');
});

test('E-C2: Servicios con sangrías (cada renglón con espacios y tabuladores delante)', () => {
  const text = read('servicios.txt').split('\n').map((l) => (l.trim() ? '      \t' + l : l)).join('\n');
  check(text, 'servicios con sangrías');
});

test('E-C2: título y frase en el mismo párrafo, y el encabezado de la página siguiente pegado al último valor (la extracción de Samuel)', () => {
  let text = read('folleto.txt');
  // La frase pegada al título: «Salud / Poder concentrarte / en lo importante» en un solo párrafo.
  text = text.replace(/^(Salud|Ahorro, inversión\ny retiro|Auto|Vida|Hogar)\n\n/gm, '$1\n');
  // El encabezado de la página siguiente pegado al último valor del elemento anterior.
  // (el PDF separa las páginas con un salto de página \f)
  text = text.replace(/\n+\f?(PRIORITY \/ (?:SALUD|AHORRO Y RETIRO|AUTO|VIDA|HOGAR)\s+0\d)/g, '\n$1');
  assert.match(text, /\n(?:Sabes|Tu|Seguir)[^\n]*\nPRIORITY \/ /, 'la variante no pegó el encabezado al valor'); // la variante es de verdad la pegada
  assert.match(text, /Salud\nPoder/);
  const b = check(text, 'folleto con párrafos pegados');
  assert.equal(b.items[2].titulo, 'Auto');
  assert.ok(!b.items[1].que_cambia_para_ti.includes('AUTO'));
});

test('E-C2: la normalización quita Markdown, sangrías, renglones vacíos repetidos y encabezados con número, y deja el contenido', () => {
  const out = normalizeForBlocks('# PRIORITY / SALUD\n\n02\n\n## Salud\n\n\n\n\n   **Herramienta:** seguro.\n---\n# PRIORITY / AUTO\n\n04\n# PRIORITY / VIDA\n# PRIORITY / HOGAR\n> cita');
  assert.doesNotMatch(out, /PRIORITY/);
  assert.match(out, /Salud\n\nHerramienta: seguro\./);
  assert.doesNotMatch(out, /\n{3,}/);
  assert.match(out, /cita/);
  // Un « / » que NO se repite no es encabezado de página.
  assert.match(normalizeForBlocks('Entrega / recogida disponible en tienda.'), /Entrega \/ recogida/);
  assert.match(normalizeForBlocks('# PRIORITY / SALUD\n# Otra cosa / distinta\n'), /Otra cosa/);
});
