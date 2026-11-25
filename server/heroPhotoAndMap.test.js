import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderPoolForHero, looksSpanish } from '../src/utils/heroPhoto.js';
import { buildSiteData, siteDataFiles, SITE_FACT_TSX, SITE_FACT } from '../src/utils/siteData.js';

// 2026-10-18, check de 48516d06: hero con bailarines (búsqueda en español) y
// marco del mapa vacío sin dirección real. Fixtures con las descripciones reales.

const POOL = [
  { description: 'people standing near red concrete building during daytime' },
  { description: 'a basket filled with flour next to a bowl of eggs' },
  { description: 'Hands kneading dough dusted with flour' },
];

test('hero: va al frente la primera foto que tiene que ver con lo buscado', () => {
  const out = orderPoolForHero(POOL, ['artisan bread', 'baker hands dough', 'bakery interior']);
  assert.equal(out[0].description, 'Hands kneading dough dusted with flour');
  assert.equal(out.length, 3);
  assert.deepEqual(out.slice(1).map((p) => p.description), [POOL[0].description, POOL[1].description]);
});

test('hero: si ninguna comparte nada, el orden no cambia; la descripción de relleno no cuenta', () => {
  assert.equal(orderPoolForHero(POOL, ['conchas mexicanas recién horneadas']), POOL);
  const fallback = [{ description: 'x' }, { description: 'artisan bread', description_fallback: true }];
  assert.equal(orderPoolForHero(fallback, ['artisan bread']), fallback);
});

test('búsquedas en español se detectan (Unsplash recibe lang=es)', () => {
  assert.equal(looksSpanish('conchas mexicanas recién horneadas'), true);
  assert.equal(looksSpanish('masa madre fermentando'), false); // sin marcas claras: se manda como está
  assert.equal(looksSpanish('manos amasando pan de casa'), true);
  assert.equal(looksSpanish('artisan bread'), false);
  assert.equal(looksSpanish('baker hands dough'), false);
});

const DESIGN = '- **Art direction:** soft-organic@1\n';
const project = (files) => new Map([['DESIGN.md', DESIGN], ...siteDataFiles(buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' })), ...files]);

// El fragmento REAL de ContactSection.tsx de 48516d06.
const CONTACT = `export function ContactSection() {
  return (
    <section>
              {/* Map card placeholder */}
              <SiteFactBlock field="address">
                <div className="rounded-3xl overflow-hidden h-48 flex items-center justify-center">
                  <SiteFact field="map" className="w-full h-full" />
                </div>
              </SiteFactBlock>
    </section>
  );
}`;

test('la pieza: el bloque del mapa no se pinta sin dirección real', () => {
  assert.match(SITE_FACT_TSX, /field === 'map' && !siteFactIsReal\('map'\)/);
  assert.ok(project([]).get(SITE_FACT));
});
