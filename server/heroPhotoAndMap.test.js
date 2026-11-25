import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSiteData, siteDataFiles, SITE_FACT_TSX, SITE_FACT } from '../src/utils/siteData.js';

// 2026-10-18, check de 48516d06: hero con bailarines (búsqueda en español) y
// marco del mapa vacío sin dirección real. Fixtures con las descripciones reales.

const POOL = [
  { description: 'people standing near red concrete building during daytime' },
  { description: 'a basket filled with flour next to a bowl of eggs' },
  { description: 'Hands kneading dough dusted with flour' },
];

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
