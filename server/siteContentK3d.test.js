import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  unstatedClaims, statedClaimKeys, catalogNamedByUser, catalogNames,
} from '../src/utils/siteContent.js';
import { buildSiteData, siteDataFiles, SITE_FACT_TSX } from '../src/utils/siteData.js';

// K3d (2026-10-18): lo que se escapó en el check de K3c (Pan de Casa dd2205b3).
// Fragmentos REALES de ese sitio como fixtures.

const DESIGN = '- **Art direction:** soft-organic@1\n';
const site = (extra = {}) => ({ ...buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' }), ...extra });
const project = (files, data = site()) => new Map([
  ['DESIGN.md', DESIGN], ['src/components/SiteFact.tsx', SITE_FACT_TSX], ...siteDataFiles(data), ...files,
]);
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
