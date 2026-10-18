import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import {
  parsePrice, cleanProducts, currencyFor, poolPhotos, assignIllustrations, productsWithoutPhoto,
  renderCatalogTs, EMPTY_EXAMPLES_TS, CATALOG_TS, CATALOG_EXAMPLES,
} from '../src/utils/catalog.js';
import { buildSiteData, siteDataFiles, pendingFields, prePublishCheck, parseSiteData, SITE_JSON } from '../src/utils/siteData.js';
import { openDrafts } from '../src/utils/siteContent.js';
import { lintFiles } from '../src/utils/directionLint.js';

// K4 (2026-10-18, Samuel): los productos viven en site.json y el sitio los lee con useCatalog().

const DESIGN = `- **Art direction:** soft-organic@1

## Approved Image Pool

| URL | Description | Credit | Role |
| --- | --- | --- | --- |
| https://images.unsplash.com/hero | people standing near a building | [A](x) | HERO (exclusive) |
| https://images.unsplash.com/a | a basket filled with flour next to eggs | [B](x) |  |
| https://images.unsplash.com/b | sweet pastry buns on a tray | [C](x) |  |
| https://images.unsplash.com/c | a loaf of sourdough bread | [D](x) |  |
`;
const site = (extra = {}) => ({ ...buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' }), ...extra });

test('precio: lo que escribe un dueño ("$15", "15.50", "1,200", "1.200,50")', () => {
  assert.equal(parsePrice('$15'), 15);
  assert.equal(parsePrice('15.50'), 15.5);
  assert.equal(parsePrice('15,5'), 15.5);
  assert.equal(parsePrice('1,200'), 1200);
  assert.equal(parsePrice('1.200,50'), 1200.5);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice('gratis'), null);
});

test('productos limpios: nombre obligatorio, ids únicos, foto propia gana a la ilustrativa', () => {
  const list = cleanProducts([
    { name: ' Concha de vainilla ', price: '$15', category: 'Pan dulce' },
    { name: 'Concha de vainilla' },
    { name: '' },
    { name: 'Hogaza', photo: 'https://cdn/x.jpg', illustration: { src: 'https://images.unsplash.com/c', alt: 'pan' } },
  ]);
  assert.deepEqual(list.map((p) => p.id), ['concha-de-vainilla', 'concha-de-vainilla-2', 'hogaza']);
  assert.equal(list[0].price, 15);
  assert.equal(list[0].category, 'Pan dulce');
  assert.equal(list[2].illustration, undefined);
});

test('moneda por país; sin país, el país es pendiente si hay precios', () => {
  assert.deepEqual(currencyFor('México'), { symbol: '$', locale: 'es-MX' });
  assert.deepEqual(currencyFor('España'), { symbol: '€', locale: 'es-ES' });
  assert.equal(currencyFor(null), null);
  const withPrice = site({ products: cleanProducts([{ name: 'Concha', price: 15 }]) });
  assert.ok(pendingFields(withPrice).includes('country'));
  const withCountry = { ...withPrice, address: { ...withPrice.address, country: 'México' } };
  assert.ok(!pendingFields(withCountry).includes('country'));
});

test('foto ilustrativa del grupo (sin el hero), por palabras puenteadas; cuenta como pendiente', () => {
  assert.deepEqual(poolPhotos(DESIGN).map((p) => p.src), ['https://images.unsplash.com/a', 'https://images.unsplash.com/b', 'https://images.unsplash.com/c']);
  const data = assignIllustrations(site({ products: [{ name: 'Concha de vainilla' }, { name: 'Hogaza de masa madre' }, { name: 'Mi foto', photo: 'https://cdn/own.jpg' }] }), DESIGN);
  assert.equal(data.products[0].illustration.src, 'https://images.unsplash.com/b'); // concha → pastry bun
  assert.equal(data.products[1].illustration.src, 'https://images.unsplash.com/c'); // hogaza → bread loaf
  assert.equal(data.products[2].illustration, undefined);
  assert.equal(productsWithoutPhoto(data), 2);
  // Una vez asignada, se queda (no cambia en cada guardado).
  assert.deepEqual(assignIllustrations(data, DESIGN).products, data.products);
  // Publicar lo cuenta.
  const files = siteDataFiles({ ...data, address: { street: 'x 1', city: 'c', country: 'México' } }, { withExamples: true });
  assert.equal(prePublishCheck(files).productPhotos, 2);
});

const typecheck = (files) => {
  const repo = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  const root = join(repo, 'node_modules', `.catalog-typecheck-${process.pid}`);
  try {
    const paths = Object.entries(files).map(([rel, content]) => {
      const p = join(root, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return p;
    });
    const program = ts.createProgram(paths, {
      jsx: ts.JsxEmit.ReactJSX, strict: true, noEmit: true, skipLibCheck: true, noUnusedLocals: true,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2020, lib: ['lib.dom.d.ts', 'lib.es2020.d.ts'], types: [], esModuleInterop: true,
      baseUrl: root, paths: { '@/*': ['./src/*'] },
    });
    return ts.getPreEmitDiagnostics(program).map((d) => `${d.file ? d.file.fileName.slice(root.length) : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const USAGE = `import { useCatalog, formatPrice, type Product } from '@/data/catalog';
export function Products() {
  const { products, groups, hiddenCount, showAll, setShowAll } = useCatalog({ limit: 8 });
  // La foto es la DIRECCIÓN (texto): lo natural para la IA (5f580031 tronó con un objeto).
  const card = (p: Product) => <article key={p.id}>{p.photo && <img src={p.photo} alt={p.photoAlt} />}<h3>{p.name}</h3>{p.price !== null && <span>{formatPrice(p.price)}</span>}</article>;
  return (<section>{groups.map((g) => <div key={g.name ?? 'all'}>{g.name && <h3>{g.name}</h3>}{g.products.map(card)}</div>)}
    {hiddenCount > 0 && !showAll && <button onClick={() => setShowAll(true)}>Ver todos</button>}<p>{products.length}</p></section>);
}
`;

test('catalog.ts compila con TypeScript real (estricto), con y sin productos, y la sección lo usa', () => {
  const real = site({ address: { street: null, city: null, country: 'México' }, products: cleanProducts([
    { name: 'Concha', price: 15, category: 'Pan dulce', illustration: { src: 'https://images.unsplash.com/b', alt: 'buns' } },
    { name: 'Hogaza', price: 80, photo: 'https://cdn/own.jpg' },
  ]) });
  for (const data of [real, site()]) {
    const diags = typecheck({
      [CATALOG_TS]: renderCatalogTs(data),
      [CATALOG_EXAMPLES]: EMPTY_EXAMPLES_TS,
      'src/components/sections/Products.tsx': USAGE,
    });
    assert.deepEqual(diags, []);
  }
  const out = renderCatalogTs(real);
  assert.match(out, /illustrative: true/);
  assert.match(out, /symbol: "\$", locale: "es-MX"/);
  assert.match(out, /const all = REAL\.length > 0 \? REAL : EXAMPLES;/); // nunca mezclados
});

const SECTION = `import { useCatalog } from '@/data/catalog';
export function ProductsSection() {
  const { products } = useCatalog();
  return (<section id="productos"><h2>Nuestros panes</h2>{products.map((p) => <article key={p.id}><h3>{p.name}</h3></article>)}</section>);
}`;
const EXAMPLES = `export interface ExampleProduct { name: string; description: string; photo: { src: string; alt: string } | null }
export const exampleProducts: ExampleProduct[] = [
  { name: 'Hogaza de la casa', description: 'Corteza crujiente.', photo: null },
  { name: 'Concha clásica', description: 'Costra de azúcar.', photo: null },
];`;
const project = (data, extra = []) => new Map([['DESIGN.md', DESIGN], ...siteDataFiles(data, { withExamples: true }), [CATALOG_EXAMPLES, EXAMPLES], ...extra]);

test('ejemplos: la sección con useCatalog() es catálogo de ejemplo; con un producto real deja de serlo', () => {
  const files = project(site(), [['src/components/sections/ProductsSection.tsx', SECTION]]);
  assert.deepEqual(openDrafts(files, parseSiteData(files.get(SITE_JSON))).map((d) => [d.kind, d.data]), [['catalog', CATALOG_EXAMPLES]]);
  const realFiles = project(site({ products: cleanProducts([{ name: 'Concha' }]) }), [['src/components/sections/ProductsSection.tsx', SECTION]]);
  assert.deepEqual(openDrafts(realFiles, parseSiteData(realFiles.get(SITE_JSON))), []);
});

test('lints: productos importados de otro lado, escritos en la sección o con su nombre a mano', () => {
  const rules = (code) => lintFiles(project(site({ products: cleanProducts([{ name: 'Concha de vainilla' }]) }),
    [['src/components/sections/ProductsSection.tsx', code]])).violations.map((v) => v.rule);
  assert.ok(rules(`import { exampleProducts } from '@/data/catalog.examples';\nexport const X = () => <section>{exampleProducts.length}</section>;`).includes('catalog-source'));
  assert.ok(rules(`const panes = [{ name: 'A', price: 35 }, { name: 'B', price: 40 }];\nexport const X = () => <section>{panes.length}</section>;`).includes('catalog-source'));
  assert.ok(rules(`const panes = [{ name: 'A', photo: '/a.jpg' }, { name: 'B', photo: '/b.jpg' }];\nexport const X = () => <section>{panes.length}</section>;`).includes('catalog-source'));
  // 2026-10-18 (check K4, pan-de-casa): los pasos del proceso (nombre + descripción) NO son catálogo.
  const steps = `const steps = [
  { number: '01', name: 'Fermentación lenta', description: 'La masa madre trabaja a su ritmo.' },
  { number: '02', name: 'Horneado en piedra', description: 'El horno de piedra da la costra.' },
  { number: '03', name: 'Corteza viva', description: 'Al salir del horno, el pan cruje.' },
];
export const X = () => <section>{steps.length}</section>;`;
  assert.ok(!rules(steps).includes('catalog-source'));
  // Una lista de pasos seguida de OTRA cosa con precio no se mezclan: cada arreglo se mide solo.
  assert.ok(!rules(`${steps}\nconst cfg = [{ price: 1 }, { price: 2 }];`).includes('catalog-source'));
  assert.ok(rules(`export const X = () => <section><h3>Concha de vainilla</h3></section>;`).includes('product-literal'));
  assert.ok(rules(`export const X = () => <section><h3>Hogaza de la casa</h3></section>;`).includes('product-literal')); // de ejemplo
  // La prosa larga puede nombrar un pan; la sección correcta no dispara nada.
  assert.ok(!rules(`export const X = () => <section><p>Empezamos horneando una concha de vainilla para la familia cada domingo por la mañana y de ahí salió todo</p></section>;`).includes('product-literal'));
  assert.deepEqual(rules(SECTION).filter((r) => r === 'catalog-source' || r === 'product-literal'), []);
});

test('el pedido real de 5f580031: "vendemos conchas y pan de masa madre" → 2 productos reales y 0 ejemplos', async () => {
  const { verifyProductOps, applyProductOps } = await import('../src/utils/catalogChat.js');
  const msg = 'Una landing page para mi panadería de puebla, vendemos conchas y pan de masa madre.';
  const v = verifyProductOps(msg, [{ op: 'add', name: 'Conchas' }, { op: 'add', name: 'Pan de masa madre' }], []);
  const { products } = applyProductOps([], v.ops);
  assert.deepEqual(products.map((p) => [p.name, p.description]), [['Conchas', null], ['Pan de masa madre', null]]);
  const out = renderCatalogTs(site({ products }));
  assert.equal((out.match(/example: false/g) ?? []).length, 2);
  assert.match(out, /const all = REAL\.length > 0 \? REAL : EXAMPLES;/); // con reales, los ejemplos no se ven
  assert.match(out, /photo: null, photoAlt: "Conchas"/);
});
