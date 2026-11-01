import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectReviewItems, parseReviewReply, applyReview, reviewListing } from '../src/utils/factReview.js';

// 2026-10-28 — R2 · D3: revisión de datos con IA (la parte sin IA: qué se manda, cómo se lee y cómo se aplica).
const ABOUT = 'src/components/sections/AboutSection.tsx';
const STORY = 'Papachoa nació en el corazón de una familia mexicana y todo empezó con una idea muy sencilla.';
const SIZES = 'Tenemos tallas para bebés, niños, jóvenes y adultos en todos los colores.';
const code = `export default function About() { return (<section><h2>Nosotros</h2><p>${STORY}</p><p>${SIZES}</p><button>Ver pijamas</button></section>); }`;
const written = new Map([[ABOUT, code], ['src/data/site.ts', 'export const x = "una frase larga que no debe revisarse jamás aquí"']]);

test('collectReviewItems: sólo frases largas de secciones y páginas; títulos, botones y otros archivos no', () => {
  const items = collectReviewItems(written);
  assert.deepEqual(items.map((i) => i.text), [STORY, SIZES]);
  assert.match(reviewListing(items), /^t1: Papachoa nació/);
});

test('parseReviewReply: acepta la frase corregida y descarta lo inseguro', () => {
  const items = collectReviewItems(written);
  const ok = parseReviewReply(JSON.stringify({ t1: 'Papachoa hace pijamas familiares en México.', t2: 'Pijamas para toda la familia.' }), items);
  assert.equal(ok.length, 2);
  // código, comillas nuevas, saltos, ids que no existen, frase igual y tamaño disparatado
  const bad = parseReviewReply(JSON.stringify({
    t1: 'Pijamas <b>cómodas</b> para tu familia en México.',
    t2: 'Pijamas "cómodas" para toda la familia de México.',
    t9: 'Algo con un id que no existe en la lista de frases.',
  }), items);
  assert.deepEqual(bad, []);
  assert.deepEqual(parseReviewReply(JSON.stringify({ t1: STORY }), items), [], 'igual a la original: nada que cambiar');
  assert.deepEqual(parseReviewReply(JSON.stringify({ t1: 'Hola.' }), items), [], 'demasiado corta');
  assert.deepEqual(parseReviewReply('no es json', items), []);
});

test('parseReviewReply: una reescritura que vuelve a afirmar algo sin respaldo se descarta (la lista de CLAIMS sigue vigilando)', () => {
  const items = collectReviewItems(written);
  const r = parseReviewReply(JSON.stringify({ t1: 'Hacemos entrega a domicilio de todas las pijamas familiares.' }), items);
  assert.deepEqual(r, []);
});

test('applyReview: cambia sólo esa frase en el código y deja el resto intacto', () => {
  const items = collectReviewItems(written);
  const { files, changed } = applyReview(written, items, [{ id: 't1', replacement: 'Papachoa hace pijamas familiares en México.' }]);
  assert.equal(changed.length, 1);
  const out = files.get(ABOUT);
  assert.ok(out.includes('Papachoa hace pijamas familiares en México.') && !out.includes('corazón de una familia'));
  assert.ok(out.includes(SIZES) && out.includes('<button>Ver pijamas</button>'));
  assert.equal(files.has('src/data/site.ts'), false);
});

test('applyReview: un `$` en la frase nueva se escribe tal cual', () => {
  const items = collectReviewItems(written);
  const { files } = applyReview(written, items, [{ id: 't2', replacement: 'Pijamas desde 5$& para toda la familia mexicana.' }]);
  assert.ok(files.get(ABOUT).includes('5$& para toda'));
});

// 6E-F · Y3: la frase del subtítulo de Priority, literal en el material, no se manda a revisión.
test('dropLiteralSentences: una frase literal del material o de los textos exactos no se revisa; una inventada sí', async () => {
  const { dropLiteralSentences } = await import('../src/utils/factReview.js');
  const HERO = 'Tu salud, tus planes, tus trayectos, las personas que amas y el lugar al que vuelves cada día no se protegen de la misma manera.';
  const INVENTED = 'Somos la aseguradora fundada en 1998 con más de 20 oficinas en el país.';
  const hero = 'src/components/sections/HeroSection.tsx';
  const items = collectReviewItems(new Map([[hero, `export default function H() { return (<section><p>${HERO}</p><p>${INVENTED}</p></section>); }`]]));
  assert.equal(items.length, 2);
  // el material trae la frase con otro formato (comillas, saltos de línea, mayúsculas)
  const source = `SERVICIOS\n«Tu salud, tus planes,\ntus trayectos, las personas que amas y el lugar al que vuelves cada día no se protegen de la misma manera.»\n\n## Textos exactos\n- ${HERO}`;
  const kept = dropLiteralSentences(items, source);
  assert.deepEqual(kept.map((i) => i.text), [INVENTED]);
  // una frase solo parecida (palabra distinta) no se salva
  assert.equal(dropLiteralSentences(items, source.replaceAll('trayectos', 'recorridos')).length, 2);
});
