import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  unstatedClaims, statedClaimKeys, openDrafts, touchedDrafts, confirmSections, catalogNamedByUser, catalogNames,
} from '../src/utils/siteContent.js';
import { buildSiteData, siteDataFiles, parseSiteData, SITE_JSON, SITE_FACT_TSX } from '../src/utils/siteData.js';
import { lintFiles, autoFixDuplicateCity } from '../src/utils/directionLint.js';
import { allowedInfra } from '../src/utils/infraLock.js';

// K3d (2026-10-18): lo que se escapó en el check de K3c (Pan de Casa dd2205b3).
// Fragmentos REALES de ese sitio como fixtures.

const DESIGN = '- **Art direction:** soft-organic@1\n';
const site = (extra = {}) => ({ ...buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' }), ...extra });
const project = (files, data = site()) => new Map([
  ['DESIGN.md', DESIGN], ['src/components/SiteFact.tsx', SITE_FACT_TSX], ...siteDataFiles(data), ...files,
]);
const rulesOf = (files, rule) => lintFiles(files).violations.filter((v) => v.rule === rule);
const keys = (t) => unstatedClaims(t, []).map((c) => c.key);

const PROMPT = 'Sitio para mi panadería de masa madre en Puebla. Vendemos pan de caja y conchas.';

const PRODUCTS = `export interface Product { id: string; name: string; description: string; draft: true }
export const products: Product[] = [
  { id: 'hogaza-masa-madre', name: 'Hogaza de la casa', description: 'Corteza crujiente y miga abierta.', draft: true },
  { id: 'pan-de-campo', name: 'Pan de campo', description: 'Un pan rústico de miga compacta.', draft: true },
  { id: 'concha-vainilla', name: 'Concha de vainilla', description: 'La concha clásica.', draft: true },
  { id: 'concha-chocolate', name: 'Concha de chocolate', description: 'Costra de cacao oscuro.', draft: true },
  { id: 'concha-fresa', name: 'Concha de fresa', description: 'Costra rosa con un toque frutal.', draft: true },
];`;

const PRODUCTS_SECTION = `import { products } from '@/data/products';
export function ProductsSection() {
  return (
    <section id="productos">
      <h2>Nuestros panes</h2>
      {products.map((product) => (
        <article key={product.id}>
          {product.draft && (
            <span className="font-mono text-xs uppercase">
              borrador
            </span>
          )}
          <h3>{product.name}</h3>
        </article>
      ))}
    </section>
  );
}`;

const ABOUT = `export function AboutSection() {
  return (
    <section id="nosotros">
      <h2>Pan hecho con tiempo, en Puebla, con nuestras manos.</h2>
      <p className="text-lg">Pan de Casa nació de una obsesión sencilla.</p>
    </section>
  );
}`;

test('"Pedir pan" (botón corto) y "si quieres apartar" son promesas de pedidos', () => {
  assert.deepEqual(keys('Pedir pan'), ['orders']);
  assert.deepEqual(keys('Ordena hoy'), ['orders']);
  assert.deepEqual(keys('Si quieres apartar, escríbenos el día anterior.'), ['orders']);
  assert.deepEqual(keys('Reservar mesa'), ['reservations']);
  // Lo neutro y la prosa siguen libres.
  assert.deepEqual(keys('Escríbenos por WhatsApp'), []);
  assert.deepEqual(keys('Aparte del pan, hacemos café.'), []);
  assert.deepEqual(keys('No hay nada que pedir más que pan bueno y tiempo para comerlo.'), []);
  // Con evidencia, pasa.
  assert.deepEqual(unstatedClaims('Pedir pan', statedClaimKeys('Tomamos pedidos por WhatsApp')), []);
});

test('el botón "Pedir pan" de un SiteFact se ve en el lint', () => {
  const header = `export function Header() {
  return <header className="h-[var(--header-h)]"><SiteFact field="whatsapp" variant="button" label="Pedir pan" /></header>;
}`;
  const v = rulesOf(project([['src/components/layout/Header.tsx', header]]), 'unrequested-claim');
  assert.equal(v.length, 1);
  assert.match(v[0].text, /Pedir pan/);
});

test('"borrador" escrito en el sitio es draft-label (se publicaría)', () => {
  const files = project([['src/data/products.ts', PRODUCTS], ['src/components/sections/ProductsSection.tsx', PRODUCTS_SECTION]]);
  const v = rulesOf(files, 'draft-label');
  assert.equal(v.length, 1);
  assert.equal(v[0].path, 'src/components/sections/ProductsSection.tsx');
  // Una palabra dentro de una frase no es una etiqueta.
  const prose = PRODUCTS_SECTION.replace('borrador', 'Un ejemplo de lo que horneamos cada día');
  assert.equal(rulesOf(project([['src/data/products.ts', PRODUCTS], ['src/components/sections/ProductsSection.tsx', prose]]), 'draft-label').length, 0);
});

test('catálogo: "pan de caja y conchas" nombra tipos, no los 5 productos inventados', () => {
  assert.deepEqual(catalogNames(PRODUCTS), ['Hogaza de la casa', 'Pan de campo', 'Concha de vainilla', 'Concha de chocolate', 'Concha de fresa']);
  assert.equal(catalogNamedByUser(PRODUCTS, PROMPT), false);
  const own = `export const products = [
  { name: 'Pan de caja', description: 'x' },
  { name: 'Conchas', description: 'y' },
];`;
  assert.equal(catalogNamedByUser(own, PROMPT), true);
  // Productos que el usuario sí listó (plural / acentos no importan).
  const listed = 'Vendemos: concha de vainilla, concha de chocolate, concha de fresa, hogaza y pan de campo.';
  assert.equal(catalogNamedByUser(PRODUCTS, listed), true);
});

test('borrador: cualquier cambio del pedido a esa sección lo confirma; lo demás sigue en borrador', () => {
  const before = project([['src/data/products.ts', PRODUCTS], ['src/components/sections/ProductsSection.tsx', PRODUCTS_SECTION],
    ['src/components/sections/AboutSection.tsx', ABOUT]]);
  const data = parseSiteData(before.get(SITE_JSON));
  assert.deepEqual(openDrafts(before, data).map((d) => d.kind), ['catalog', 'story']);
  // Un cambio SÓLO de diseño a la historia (clases): cuenta.
  const after = new Map(before).set('src/components/sections/AboutSection.tsx', ABOUT.replace('text-lg', 'text-xl'));
  const touched = touchedDrafts(before, after, data);
  assert.deepEqual(touched.map((s) => s.kind), ['story']);
  const confirmed = confirmSections(data, touched);
  assert.deepEqual(openDrafts(after, confirmed).map((d) => d.kind), ['catalog']);
  // Cambiar sólo los datos del catálogo también cuenta.
  const after2 = new Map(after).set('src/data/products.ts', PRODUCTS.replace('Concha de fresa', 'Concha de nata'));
  assert.deepEqual(touchedDrafts(after, after2, confirmed).map((s) => s.kind), ['catalog']);
  // Un pedido que no toca la sección no confirma nada.
  const after3 = new Map(after).set('src/components/sections/HeroSection.tsx', '<section><h1>Hola</h1></section>');
  assert.deepEqual(touchedDrafts(after, after3, confirmed), []);
});

test('primera generación: nada que confirmar (no había borradores antes)', () => {
  const before = project([]);
  const after = project([['src/components/sections/AboutSection.tsx', ABOUT]]);
  assert.deepEqual(touchedDrafts(before, after, parseSiteData(after.get(SITE_JSON))), []);
});

test('la ciudad aparte de la dirección (que ya la trae) se quita sin IA', () => {
  const contact = `export function ContactSection() {
  return (
    <section>
      <SiteFactBlock field="address">
        <div>
          <span>Dirección</span>
          <SiteFact field="address" />
          <SiteFact field="city" />
        </div>
      </SiteFactBlock>
    </section>
  );
}`;
  const footer = `export function Footer() {
  return (
    <footer>
      <SiteFactBlock field="address">
        <span><SiteFact field="address" /></span>
      </SiteFactBlock>
      <SiteFactBlock field="city">
        <span><SiteFact field="city" /></span>
      </SiteFactBlock>
      <SiteFactBlock field="phone"><SiteFact field="phone" /></SiteFactBlock>
    </footer>
  );
}`;
  const files = project([['src/components/sections/ContactSection.tsx', contact], ['src/components/layout/Footer.tsx', footer]]);
  assert.equal(rulesOf(files, 'duplicate-city').length, 2);
  const { files: fixed, fixed: n } = autoFixDuplicateCity(files);
  assert.equal(n, 2);
  assert.doesNotMatch(fixed.get('src/components/sections/ContactSection.tsx'), /field="city"/);
  assert.doesNotMatch(fixed.get('src/components/layout/Footer.tsx'), /field="city"/);
  assert.match(fixed.get('src/components/layout/Footer.tsx'), /field="phone"/);
  assert.equal(rulesOf(fixed, 'duplicate-city').length, 0);
  // La ciudad sola (sin dirección en el archivo) es legítima.
  const hero = `export function Hero() { return <section><SiteFact field="city" /></section>; }`;
  assert.equal(rulesOf(project([['src/components/sections/HeroSection.tsx', hero]]), 'duplicate-city').length, 0);
});

test('candado: "Vendemos pan de caja y conchas" no pide base de datos', () => {
  const v = allowedInfra({ claims: [{ kind: 'data', quote: 'Vendemos pan de caja y conchas' }], request: PROMPT });
  assert.equal(v.allowed.size, 0);
  assert.deepEqual(v.rejected.map((r) => r.reason), ['no-cue']);
  // Un pedido real sigue pasando.
  const real = allowedInfra({
    claims: [{ kind: 'data', quote: 'formulario de contacto que guarde los mensajes' }, { kind: 'auth', quote: 'panel para ver las citas' }],
    request: 'Quiero un formulario de contacto que guarde los mensajes y un panel para ver las citas.',
  });
  assert.deepEqual([...real.allowed].sort(), ['auth', 'data']);
});
