import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintFiles, autoFixGridLayout } from '../src/utils/directionLint.js';
import { DIRECTIONS } from '../src/services/design/directions.js';
import { KIT_PIECES } from '../src/services/kits/catalog.js';
import { offeredKitPieces } from '../src/utils/kitMaterialize.js';

// 2026-10-18, bloque GALERÍA (Samuel): Wyrd decide la forma; la IA el contenido.

const project = (direction, files) => new Map([['DESIGN.md', `- **Art direction:** ${direction}@1\n`], ...files]);
const rulesOf = (files, rule) => lintFiles(files).violations.filter((v) => v.rule === rule);

test('cada dirección declara su galería y si admite tarjeta destacada', () => {
  const grids = Object.fromEntries(Object.entries(DIRECTIONS).map(([id, d]) => [id, d.versions[1].grids]));
  assert.deepEqual(grids, {
    'editorial-serif': { gallery: 'asym', feature: true },
    'dark-cinematic': { gallery: 'panels', feature: false },
    'soft-organic': { gallery: 'asym', feature: true },
    'bold-geometric': { gallery: 'hard', feature: false },
    'minimal-swiss': { gallery: 'rows', feature: false },
    'warm-institutional': { gallery: 'rows', feature: false },
    'handmade-tender': { gallery: 'asym', feature: true },
    'street-maximalist': { gallery: 'hard', feature: false },
  });
});

test('las dos piezas se ofrecen con dirección fijada, con su frontera en el contrato', () => {
  const ids = offeredKitPieces({ direction: 'soft-organic', request: 'panadería', catalog: KIT_PIECES, byDirection: {}, designMd: '- **Art direction:** soft-organic@1\n' }).map((p) => p.id);
  assert.ok(ids.includes('escena/Gallery') && ids.includes('escena/CardGrid'));
  const gallery = KIT_PIECES.find((p) => p.id === 'escena/Gallery');
  const cards = KIT_PIECES.find((p) => p.id === 'escena/CardGrid');
  assert.match(gallery.contract.whenNot, /Cards with text \(use CardGrid\)/);
  assert.match(cards.contract.whenNot, /photos only \(use Gallery\)/);
  assert.match(cards.contract.whenNot, /1–2 cards/);
  assert.match(cards.contract.whenNot, /numbered list of services/);
  assert.match(cards.content, /justify-center/); // última fila centrada
  assert.match(cards.content, /photos\[0\] === true/); // destacada sólo con foto
});

test('Galería con otra forma o tarjeta destacada donde la dirección no la permite → arreglo sin IA', () => {
  const page = `export function Sections() {
  return (<main>
    <Gallery photos={photos} layout="rows" id="galeria" />
    <CardGrid columns={3} feature>{items.map((it) => <article key={it.id}>{it.name}</article>)}</CardGrid>
  </main>);
}`;
  const swiss = project('minimal-swiss', [['src/components/sections/Showcase.tsx', page.replace('layout="rows"', 'layout="asym"')]]);
  assert.equal(rulesOf(swiss, 'grid-layout').length, 2);
  const { files: fixed, fixed: n } = autoFixGridLayout(swiss);
  assert.equal(n, 2);
  const out = fixed.get('src/components/sections/Showcase.tsx');
  assert.match(out, /<Gallery layout="rows" photos=\{photos\} id="galeria" \/>/);
  assert.match(out, /<CardGrid columns=\{3\}>/);
  assert.equal(rulesOf(fixed, 'grid-layout').length, 0);
  // Orgánica: asym y destacada permitida → sólo se agrega la forma si falta.
  const organic = project('soft-organic', [['src/components/sections/Showcase.tsx', page.replace(' layout="rows"', '')]]);
  const o = autoFixGridLayout(organic).files.get('src/components/sections/Showcase.tsx');
  assert.match(o, /<Gallery layout="asym" photos/);
  assert.match(o, /<CardGrid columns=\{3\} feature>/);
});

test('tarjetas con tamaños mezclados a mano → grid-spans; la maqueta editorial 5/7 no cuenta', () => {
  const bento = `export function Products() {
  return (<section className="grid grid-cols-1 md:grid-cols-3 gap-6">
    {products.map((p, i) => <article key={p.id} className={i === 0 ? 'md:col-span-2 md:row-span-2 rounded-lg' : 'rounded-lg'}>{p.name}</article>)}
  </section>);
}`;
  const editorial = `export function About() {
  return (<section className="grid lg:grid-cols-12 gap-8">
    <div className="lg:col-span-5"><h2>Hecho con tiempo</h2></div>
    <div className="lg:col-span-7"><BrandPhoto src="x" alt="y" /></div>
  </section>);
}`;
  const equal = `export function Services() {
  return (<section className="grid md:grid-cols-3 gap-6">{items.map((it) => <article key={it.id}>{it.name}</article>)}</section>);
}`;
  const files = project('soft-organic', [
    ['src/components/sections/Products.tsx', bento],
    ['src/components/sections/About.tsx', editorial],
    ['src/components/sections/Services.tsx', equal],
  ]);
  const v = rulesOf(files, 'grid-spans');
  assert.deepEqual(v.map((x) => x.path), ['src/components/sections/Products.tsx']);
});

test('card-uneven: tamaño por posición dentro de CardGrid (el caso real de 2f3c7b2e); tarjetas iguales no', () => {
  const real = `export function ProductsSection() {
  return (<CardGrid columns={2} feature={true}>
    {products.map((product, index) => (
      <article key={product.id} className="flex flex-col">
        <div className={index === 0 ? 'aspect-[4/3] w-full overflow-hidden' : 'aspect-[3/2] w-full overflow-hidden'}>
          <BrandPhoto src={product.image} alt={product.imageAlt} className="h-full w-full" loading={index === 0 ? 'eager' : 'lazy'} />
        </div>
        <h3>{product.name}</h3>
      </article>
    ))}
  </CardGrid>);
}`;
  const v = rulesOf(project('soft-organic', [['src/components/sections/ProductsSection.tsx', real]]), 'card-uneven');
  assert.equal(v.length, 1);
  assert.match(v[0].text, /index === 0 \? 'aspect-\[4\/3\]/);
  // loading según la posición no es tamaño; tarjetas iguales tampoco.
  const even = real.replace("index === 0 ? 'aspect-[4/3] w-full overflow-hidden' : 'aspect-[3/2] w-full overflow-hidden'", "'aspect-[3/2] w-full overflow-hidden'");
  assert.equal(rulesOf(project('soft-organic', [['src/components/sections/ProductsSection.tsx', even]]), 'card-uneven').length, 0);
});

test('CardGrid: con 2 columnas la destacada (con foto) ocupa la fila entera; el contrato prohíbe tamaño por posición', () => {
  const k = KIT_PIECES.find((p) => p.id === 'escena/CardGrid');
  assert.match(k.content, /const wide = feature && columns !== 3 && n >= 3 && n <= 7 && photos\[0\] === true;/);
  assert.match(k.contract.where, /never size a card by its position/);
});

test('card-uneven también fuera de CardGrid: un div de rejilla propio con tamaño por posición', () => {
  const own = `export function Gallery() {
  return (<div className="grid grid-cols-2 gap-6">
    {photos.map((p, i) => (
      <figure key={p.src} className={i % 3 === 0 ? 'col-span-2 aspect-[16/9]' : 'aspect-square'}><BrandPhoto src={p.src} alt={p.alt} /></figure>
    ))}
  </div>);
}`;
  const v = rulesOf(project('soft-organic', [['src/components/sections/Photos.tsx', own]]), 'card-uneven');
  assert.equal(v.length, 1);
  // Alternar el lado (zigzag) no es tamaño; un retraso de animación por índice tampoco.
  const zig = `export function Steps() {
  return (<div>{steps.map((s, i) => (
    <article key={s.id} className={i % 2 === 0 ? 'lg:flex-row' : 'lg:flex-row-reverse'} style={{ transitionDelay: i * 80 + 'ms' }}><h3>{s.title}</h3></article>
  ))}</div>);
}`;
  assert.equal(rulesOf(project('soft-organic', [['src/components/sections/Steps.tsx', zig]]), 'card-uneven').length, 0);
});
