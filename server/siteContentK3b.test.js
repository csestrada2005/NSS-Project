import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  factsOnlyMessage, statedClaimKeys, unstatedClaims, contentSections, openDrafts, confirmSections,
  verifiedContentKinds,
} from '../src/utils/siteContent.js';
import { buildSiteData, siteDataFiles, parseSiteData, prePublishCheck, withStated, SITE_JSON, SITE_FACT_TSX } from '../src/utils/siteData.js';

// K3b (2026-10-18): Pan de Casa (aa560f0c) salió con un negocio de ficción.
// Fragmentos REALES de ese sitio como fixtures.

const DESIGN = '- **Art direction:** soft-organic@1\n';

const site = (extra = {}) => ({ ...buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' }), ...extra });
const project = (files, data = site()) => new Map([
  ['DESIGN.md', DESIGN], ['src/components/SiteFact.tsx', SITE_FACT_TSX], ...siteDataFiles(data), ...files,
]);

// --- Parte 1: sólo datos ------------------------------------------------------

test('K3b-1/2: sólo datos (cinturón sin IA)', () => {
  for (const m of ['mi teléfono es 222 123 4567', 'también es mi WhatsApp', 'no, es 222 765 4321', 'abrimos de 9 a 6',
    'mi WhatsApp es otro', 'mi correo es el de siempre', 'pon mi teléfono 222 123 4567', 'estamos en Av. Juárez 120, Monterrey']) {
    assert.equal(factsOnlyMessage(m), true, m);
  }
  for (const m of ['mi correo es hola@pandecasa.mx y agrega una sección de preguntas frecuentes', '¿cuál es mi teléfono?',
    'mi teléfono no se ve en el sitio', 'nuestro horario debería verse más grande', 'cambia el color del botón',
    'agrega una galería']) {
    assert.equal(factsOnlyMessage(m), false, m);
  }
});

// --- Parte 3: nivel 1 -------------------------------------------------------------

test('nivel 1: las afirmaciones del sitio de Pan de Casa sin evidencia', () => {
  const flagged = (t) => unstatedClaims(t, []).map((c) => c.key);
  assert.deepEqual(flagged('Cada pieza sale del horno con tiempo, cariño y los mejores ingredientes. Sin conservadores, sin prisa.'), ['no-preservatives']);
  assert.deepEqual(flagged('La forma más rápida de hacer tu pedido es por WhatsApp. Te respondemos en minutos y acordamos la entrega juntos.').sort(),
    ['delivery', 'orders', 'response'].sort());
  assert.deepEqual(flagged('— entrega local y pedidos especiales').sort(), ['delivery', 'orders']);
  // 2026-10-18 (Samuel): las horas de proceso son creativas, ya no son nivel 1.
  assert.deepEqual(flagged('Hogaza de masa madre con corteza crujiente. Fermentación larga de 18 horas.'), []);
  assert.deepEqual(flagged('Hacer un pedido'), ['orders']);
});

test('nivel 2 y tono: se permiten', () => {
  for (const t of ['Escríbenos por WhatsApp o visítanos en Guadalajara. Horneamos con amor y entregamos con cariño.',
    'Usamos harinas de molino, fermentaciones largas y el mismo cuidado de siempre.', 'Panadería Artesanal · Guadalajara',
    'Empezamos horneando para la familia, compartiendo lo que salía del horno con los vecinos.',
    'Hogaza de masa madre con corteza crujiente y miga abierta.', 'Escríbenos por WhatsApp', 'Pan hecho con cuidado']) {
    assert.deepEqual(unstatedClaims(t, []), [], t);
  }
});

test('K3b-6: lo que el usuario dijo se conserva (cifras con su número)', () => {
  const keys = statedClaimKeys('Panadería de masa madre en Zapopan, hacemos entregas a domicilio. Tenemos 20 años horneando.');
  assert.ok(keys.includes('delivery') && keys.includes('years:20'));
  assert.deepEqual(unstatedClaims('Entrega a domicilio en todo Zapopan', keys), []);
  assert.deepEqual(unstatedClaims('Más de 20 años horneando', keys), []);
  assert.deepEqual(unstatedClaims('30 años de tradición', keys).map((c) => c.key), ['years:30']);
});

// --- Parte 4: borradores -------------------------------------------------------------

const BREADS = `export interface Bread { id: string; name: string; description: string }
export const breads: Bread[] = [
  { id: 'a', name: 'Pan Rústico', description: 'Hogaza de la casa.' },
  { id: 'b', name: 'Canasta Surtida', description: 'Panes del día.' },
];`;
const BREADS_SECTION = `import { breads } from '@/data/breads';
export function BreadsSection() {
  const [featured, ...rest] = breads;
  return (
    <section id="nuestros-panes">
      <h2>Nuestros panes</h2>
      {rest.map((b) => <article key={b.id}>{b.name}</article>)}
    </section>
  );
}`;
const ABOUT = `export function AboutSection() {
  return (
    <section id="quienes-somos">
      <h2>Pan hecho con las manos, no con prisa</h2>
      <p>Somos una panadería de barrio en Guadalajara.</p>
    </section>
  );
}`;

test('K3b-5: catálogo e historia son borradores; "Es correcto" sobrevive a regenerar otra parte, no a una reescritura', () => {
  const files = project([['src/data/breads.ts', BREADS], ['src/components/sections/BreadsSection.tsx', BREADS_SECTION],
    ['src/components/sections/AboutSection.tsx', ABOUT]]);
  const data = parseSiteData(files.get(SITE_JSON));
  const drafts = openDrafts(files, data);
  assert.deepEqual(drafts.map((d) => [d.kind, d.label, d.section, d.items ?? null]),
    [['catalog', 'Nuestros panes', 0, 2], ['story', 'Pan hecho con las manos, no con prisa', 0, null]]);
  // "Es correcto" en la historia.
  const confirmed = confirmSections(data, [drafts[1]]);
  const after = new Map(files).set(SITE_JSON, siteDataFiles(confirmed).get(SITE_JSON));
  assert.deepEqual(openDrafts(after, confirmed).map((d) => d.kind), ['catalog']);
  // Regenerar OTRA parte (el hero) no la vuelve a marcar.
  after.set('src/components/sections/HeroSection.tsx', '<section><h1>Hola</h1></section>');
  assert.deepEqual(openDrafts(after, confirmed).map((d) => d.kind), ['catalog']);
  // La IA reescribe la historia → vuelve a ser borrador.
  after.set('src/components/sections/AboutSection.tsx', ABOUT.replace('de barrio', 'familiar'));
  assert.deepEqual(openDrafts(after, confirmed).map((d) => d.kind).sort(), ['catalog', 'story']);
});

test('secciones en un mismo archivo: la franja va al <section> correcto, no al archivo entero', () => {
  const index = `export default function Index() {
  return (<main>
    <section id="portada"><h1>Pan de Casa</h1></section>
    <section id="quienes-somos"><h2>Quiénes somos</h2><p>Somos de barrio.</p></section>
  </main>);
}`;
  const files = project([['src/pages/Index.tsx', index]]);
  const drafts = openDrafts(files, parseSiteData(files.get(SITE_JSON)));
  assert.deepEqual(drafts.map((d) => [d.kind, d.slug, d.section]), [['story', 'src/pages/Index', 1]]);
});

test('contenido citado del usuario: sólo si la cita está tal cual y tiene sustancia', () => {
  const msg = 'Agrega nuestros panes: vendemos bolillo, concha y telera todos los días';
  assert.deepEqual(verifiedContentKinds(msg, [{ kind: 'catalog', quote: 'vendemos bolillo, concha y telera' }]), ['catalog']);
  assert.deepEqual(verifiedContentKinds(msg, [{ kind: 'catalog', quote: 'vendemos pan dulce y salado' }]), []);
  assert.deepEqual(verifiedContentKinds(msg, [{ kind: 'catalog', quote: 'panes' }]), []);
  assert.deepEqual(verifiedContentKinds(msg, [{ kind: 'pricing', quote: 'vendemos bolillo, concha y telera' }]), []);
});

// --- Testimonios / equipo / preguntas: se omiten ----------------------------------

const TESTIMONIALS = `export function TestimonialsSection() {
  return (
    <section id="testimonios">
      <h2>Lo que dicen nuestros clientes</h2>
      <blockquote>"El mejor pan de Guadalajara" — Ana</blockquote>
    </section>
  );
}
export default TestimonialsSection;`;

// 2026-10-18 (Samuel): los borradores ya no se avisan en Publicar; las afirmaciones sí.
test('K3b-7: Publicar lista las afirmaciones que quedaron (ya no los borradores)', () => {
  const files = project([['src/data/breads.ts', BREADS], ['src/components/sections/BreadsSection.tsx', BREADS_SECTION],
    ['src/components/sections/HeroSection.tsx', '<section><p>Sin conservadores, sin prisa.</p></section>']],
  site({ phone: '1', whatsapp: '1', email: 'a@b.mx', address: { street: 'x 1', city: 'c', country: 'México' }, hours: [{ days: 'L', open: '9', close: '18' }], social: { instagram: '@p' }, logo: 'l' }));
  const check = prePublishCheck(files);
  assert.equal(check.kind, 'pending');
  assert.equal('drafts' in check, false);
  assert.deepEqual(check.claims, ['sin conservadores']);
});
