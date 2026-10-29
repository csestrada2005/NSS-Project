import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'esbuild';
import {
  statedClaimKeys, unstatedClaims, contentHash, truncateCatalog, catalogItemCount, dropOmittedSteps,
} from '../src/utils/siteContent.js';
import { KIT_PIECES } from '../src/services/kits/catalog.js';

// K3c (2026-10-18): lo que se escapó en el check de Pan de Casa (305c013a).

const PROMPT = 'Sitio de una sola página para mi panadería Pan de Casa en Guadalajara. Hacemos entregas a domicilio en Zapopan y horneamos con masa madre desde hace 20 años. Nuestra historia: abrimos en 2006 con las recetas de mi abuela Lupita. Secciones: portada, nuestros panes, quiénes somos y contacto.';
const keys = (t) => unstatedClaims(t, []).map((c) => c.key);

test('pedidos: las frases reales del check sin evidencia', () => {
  assert.deepEqual(keys('Pedir por WhatsApp'), ['orders']);
  assert.deepEqual(keys('¿Lista para pedir tu hogaza?'), ['orders']);
  assert.deepEqual(keys('Cuéntanos qué necesitas y te avisamos cuándo estará listo tu pan.'), ['orders']);
  assert.deepEqual(keys('Escríbenos por WhatsApp'), []);
});

test('cifras: cualquier "N horas" y "N %" (las del check)', () => {
  assert.deepEqual(keys('Fermentada lentamente durante 18 horas para un sabor profundo.'), []);
  assert.deepEqual(keys('Elaborado con harina integral de centeno al 70%.'), ['percent:70']);
  assert.deepEqual(keys('Pan con 20 % de descuento').sort(), ['percent:20', 'promo']);
});

test('24 horas es servicio: sólo con "24 horas" dicho; "24 panes" no lo respalda', () => {
  assert.deepEqual(keys('Abierto 24 horas'), ['allday']);
  assert.deepEqual(unstatedClaims('Abierto 24 horas', statedClaimKeys('horneamos 24 panes al día')).map((c) => c.key), ['allday']);
  assert.deepEqual(unstatedClaims('Abierto 24 horas', statedClaimKeys('atendemos 24 horas')), []);
  assert.deepEqual(unstatedClaims('Atención 24/7', statedClaimKeys('estamos abiertos 24/7')), []);
});

test('el prompt del check respalda lo que dice (entregas → pedidos, 20 años, 2006)', () => {
  const stated = statedClaimKeys(PROMPT);
  for (const t of ['Entregas a domicilio en Zapopan', 'Pide a domicilio por WhatsApp', 'Pedir por WhatsApp',
    'Más de 20 años horneando', 'Desde 2006, con las recetas de la abuela']) {
    assert.deepEqual(unstatedClaims(t, stated), [], t);
  }
  assert.deepEqual(unstatedClaims('Desde 1998', stated).map((c) => c.key), ['years:1998']);
  assert.deepEqual(unstatedClaims('Fermentación de 18 horas', stated), []);
});

test('nivel 1 recortado (2026-10-18): proceso libre; promociones y 24 horas siguen pidiendo evidencia', () => {
  const stated = statedClaimKeys('Una landing para mi panadería en Puebla, pan de masa madre.');
  for (const t of ['Fermentación lenta: mínimo doce horas', 'Horno de piedra a 250 °C', 'Reposa 36 horas en frío']) {
    assert.deepEqual(unstatedClaims(t, stated), [], t);
  }
  assert.deepEqual(unstatedClaims('2x1 los martes', stated).map((c) => c.key), ['promo']);
  assert.deepEqual(unstatedClaims('Envío gratis en compras grandes', stated).map((c) => c.key).sort(), ['delivery', 'promo']);
  assert.deepEqual(unstatedClaims('Abierto 24 horas', stated).map((c) => c.key), ['allday']);
  assert.deepEqual(unstatedClaims('2x1 los martes', statedClaimKeys('tenemos 2x1 los martes')), []);
});

test('huella: el diseño no la cambia; el texto sí', () => {
  const a = '<section className="py-24"><h2>Nuestra historia</h2><p>Abrimos en 2006.</p></section>';
  const b = '<section className="py-32 md:py-40 bg-[hsl(var(--brand-bg))]"><h2 className="text-5xl">Nuestra historia</h2><p className="mt-6">Abrimos en 2006.</p></section>';
  const c = a.replace('Abrimos en 2006.', 'Abrimos en 2006 con la abuela.');
  assert.equal(contentHash(a), contentHash(b));
  assert.notEqual(contentHash(a), contentHash(c));
});

// breads.ts real del check (8 productos), recortado.
const BREADS = `export interface Bread {
  id: string;
  name: string;
  description: string;
  image: string;
}

export const breads: Bread[] = [
${['Hogaza de la Casa', 'Pan de Centeno', 'Baguette Artesanal', 'Chapata', 'Pan de Nuez', 'Focaccia del Día', 'Pan Dulce de Casa', 'Pan de Semillas']
    .map((n, i) => `  {\n    id: 'p${i}',\n    name: '${n}',\n    description: 'Masa {suave}, "rica" — con [semillas].',\n    image: 'https://images.unsplash.com/x?w=1080',\n  },`).join('\n')}
];
`;

test('catálogo de ejemplo: tope de 4 productos y el archivo sigue compilando', async () => {
  assert.equal(catalogItemCount(BREADS), 8);
  const cut = truncateCatalog(BREADS, 4);
  assert.equal(catalogItemCount(cut), 4);
  assert.match(cut, /Chapata/);
  assert.doesNotMatch(cut, /Pan de Nuez/);
  await transform(cut, { loader: 'ts' });
  assert.equal(truncateCatalog(cut, 4), cut);
});

test('plan: preguntas frecuentes sin contenido → el paso se descarta antes de construir', () => {
  const faq = { order: 1, action: 'create', file_path: 'src/components/sections/FAQSection.tsx', description: 'FAQ section', requires_steps: [] };
  const index = { order: 2, action: 'modify', file_path: 'src/pages/Index.tsx', description: 'Render FAQSection after Contact', requires_steps: [1] };
  const hero = { order: 3, action: 'modify', file_path: 'src/components/sections/HeroSection.tsx', description: 'Bigger headline', requires_steps: [] };
  const only = dropOmittedSteps([faq, index]);
  assert.equal(only.nothingLeft, true);
  assert.deepEqual(only.dropped, [{ file: faq.file_path, kind: 'faq' }]);
  const mixed = dropOmittedSteps([faq, index, hero]);
  assert.equal(mixed.nothingLeft, false);
  assert.deepEqual(mixed.steps.map((s) => s.order), [2, 3]);
  assert.deepEqual(mixed.steps[0].requires_steps, []);
  assert.match(mixed.steps[0].description, /Do NOT import or render FAQSection/);
  assert.equal(mixed.steps[1].description, 'Bigger headline');
  assert.equal(dropOmittedSteps([faq, index], ['faq']).dropped.length, 0);
  // Testimonios y equipo igual.
  assert.equal(dropOmittedSteps([{ ...faq, file_path: 'src/components/sections/TestimonialsSection.tsx' }]).dropped[0].kind, 'testimonials');
  assert.equal(dropOmittedSteps([{ ...faq, file_path: 'src/components/sections/TeamSection.tsx' }]).dropped[0].kind, 'team');
});

test('BrandPhoto (desde 1.2.0): respeta absolute/fixed/sticky (el título del hero ya no queda sobre el fondo)', async () => {
  const kit = KIT_PIECES.find((k) => k.id === 'escena/BrandPhoto');
  // 1.3.0 (K4): además acepta src como { src, alt }.
  assert.equal(kit.version, '1.4.0');
  assert.deepEqual(kit.history.map((h) => h.version), ['1.3.0', '1.2.0', '1.1.0', '1.0.0']);
  assert.match(kit.content, /POSITIONED\.test\(className\) \? '' : 'relative '/);
  const js = (await transform(kit.content, { loader: 'tsx' })).code;
  const re = new Function(`${/const POSITIONED = [^;]+;/.exec(js)[0]} return POSITIONED;`)();
  assert.equal(re.test('absolute inset-0 h-full w-full object-cover'), true);
  assert.equal(re.test('aspect-[4/5] w-full'), false);
  assert.equal(re.test('md:absolute-ish'), false);
});
