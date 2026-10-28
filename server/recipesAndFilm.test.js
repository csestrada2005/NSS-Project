import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requiredRecipes, mergeRecipes, formsWithoutStorage } from '../src/utils/requiredRecipes.js';
import { parseObjects, resolveObjects, matchPhotos } from '../src/utils/objectPlan.js';
import { productFactsLine, parseProductFacts, featuresStatedIn } from '../src/utils/productFacts.js';
import { lintFiles, lintCounts } from '../src/utils/directionLint.js';
import { buildThemeFile } from '../src/utils/directionTheme.js';
import { offeredKitPieces } from '../src/utils/kitMaterialize.js';
import { KIT_PIECES, FIRMA_BY_DIRECTION } from '../src/services/kits/catalog.js';
import { DIRECTIONS } from '../src/services/design/directions.js';

// Check de Parkeame c3eb58e4 (2026-10-15): recetas que no dependen del
// clasificador, película de escenas, ilustración de producto y fotos con estilo.
const PEDIDO_1 = 'Crea el sitio de "Parkeame", una app para entrar y salir de estacionamientos con un QR. Estilo oscuro y futurista. ' +
  'La portada es una película que avanza con el scroll en 5 escenas (notificación en el celular, escanear el QR, pagar, confirmación, manifiesto). ' +
  'Páginas: Soluciones, Nosotros, FAQ, Contacto con formulario, Términos y Aviso de privacidad. Lista de espera con correo.';
const CINE = '- **Art direction:** dark-cinematic@1\n- **Digital product:** yes · **Product features (stated by the client):** scan, payments\n';

test('VARIANZA: el mismo pedido corrido 3 veces envía siempre las mismas recetas obligatorias, diga lo que diga el clasificador', () => {
  // Tres corridas del clasificador (IA): cada vez devuelve algo distinto, incluso nada.
  const classifierRuns = [
    ['react-spa-provider-routing', 'framer-motion-hero-entrance', 'scroll-reveal-interaction', 'rhf-zod-validation'],
    ['nebu-public-form-safe', 'react-spa-provider-routing', 'high-fidelity-motion-system'],
    [],
  ];
  const sent = classifierRuns.map((c) => {
    const required = requiredRecipes({ request: PEDIDO_1, designMd: CINE }).ids;
    return { required, merged: mergeRecipes(required, c) };
  });
  // Las obligatorias son idénticas en las tres corridas…
  assert.deepEqual(sent[1].required, sent[0].required);
  assert.deepEqual(sent[2].required, sent[0].required);
  // …y están en lo que se envía todas las veces (el clasificador sólo agrega).
  for (const s of sent) for (const id of s.required) assert.ok(s.merged.includes(id), id);
  for (const id of ['nebu-public-form-safe', 'rhf-zod-validation', 'high-fidelity-motion-system', 'scroll-reveal-interaction']) {
    assert.ok(sent[0].required.includes(id), id);
  }
  assert.deepEqual(mergeRecipes(['a'], ['b', 'a']), ['a', 'b']);
});

test('recetas por dirección vienen del catálogo; la suiza no fuerza movimiento', () => {
  assert.deepEqual(requiredRecipes({ request: 'una página', designMd: '- **Art direction:** minimal-swiss@1' }).ids, []);
  assert.ok(DIRECTIONS['dark-cinematic'].versions[1].recipes.includes('high-fidelity-motion-system'));
  assert.deepEqual(requiredRecipes({ request: 'una página', designMd: '' }).ids, []);
});

test('formulario sin migración → nota para un reintento; con migración, nada', () => {
  assert.match(formsWithoutStorage(PEDIDO_1, [{ file_path: 'src/pages/Contact.tsx' }]), /writes no migration/);
  assert.equal(formsWithoutStorage(PEDIDO_1, [{ file_path: 'supabase/migrations/1_waitlist.sql' }]), null);
  assert.equal(formsWithoutStorage('una landing de una panadería', [{ file_path: 'src/pages/Index.tsx' }]), null);
});

test('funciones del producto: sólo las que el texto del pedido respalda', () => {
  assert.deepEqual(featuresStatedIn(PEDIDO_1, ['notifications', 'scan', 'payments']), ['notifications', 'scan', 'payments']);
  assert.deepEqual(featuresStatedIn('una app para reservar mesas', ['notifications', 'payments']), []);
  const line = productFactsLine({ digital: true, features: ['scan'] });
  assert.deepEqual(parseProductFacts(`x\n${line}\n`), { digital: true, features: ['scan'] });
  assert.deepEqual(parseProductFacts(productFactsLine({ digital: false })), { digital: false, features: [] });
});

test('escenas de la cinematográfica: ilustración de producto antes que foto, y un solo lenguaje visual', () => {
  const objects = parseObjects([
    { name: 'escaneo', context: 'scene', medium: 'product-illustration', piece: 'scan' },
    { name: 'calle', context: 'scene', medium: 'photo', photo_query: 'night street', photo_match: ['street'] },
    { name: 'pago', context: 'scene', medium: 'product-illustration', piece: 'payment' },
    { name: 'notificación', context: 'scene', medium: 'product-illustration', piece: 'notification' },
  ]);
  const { resolved, searches } = resolveObjects(objects, { direction: 'dark-cinematic', screenshots: 0, digital: true, features: ['scan', 'payments'] });
  const by = Object.fromEntries(resolved.map((o) => [o.name, o]));
  assert.equal(by['escaneo'].medium, 'product-illustration');
  assert.equal(by['pago'].medium, 'product-illustration');
  // El cliente no nombró notificaciones: baja de medio.
  assert.notEqual(by['notificación'].medium, 'product-illustration');
  assert.match(by['notificación'].reason, /no nombró esa función|no es producto digital/);
  // No se mezcla foto de banco con ilustraciones en la misma película.
  assert.notEqual(by['calle'].medium, 'photo');
  assert.equal(by['calle'].reason, 'un solo lenguaje visual en la película');
  assert.equal(searches.length, 0);
  // Un negocio no digital nunca recibe ilustración de producto.
  const dentist = resolveObjects(parseObjects([{ name: 'cita', context: 'scene', medium: 'product-illustration', piece: 'notification' }]),
    { direction: 'dark-cinematic', screenshots: 0, digital: false, features: [] }).resolved[0];
  assert.notEqual(dentist.medium, 'product-illustration');
});

test('fotos con estilo: en la cinematográfica sólo oscuras; una descripción que repite la búsqueda no confirma nada', () => {
  const imgs = [
    { url: 'claro', description: 'phone scanning a qr code', color: '#f0f0f0' },
    { url: 'oscuro', description: 'phone scanning a qr code at night', color: '#1a2026' },
    { url: 'relleno', description: 'qr code scan', description_fallback: true, color: '#101010' },
  ];
  assert.deepEqual(matchPhotos(imgs, ['qr'], 'dark-cinematic').map((i) => i.url), ['oscuro']);
  assert.deepEqual(matchPhotos(imgs, ['qr'], 'editorial-serif').map((i) => i.url), ['claro', 'oscuro']);
});

test('revisor: formulario que no guarda, capa fija en la portada, datos simulados y funciones no nombradas', () => {
  const files = new Map([
    ['DESIGN.md', CINE],
    ['src/components/sections/WaitlistSection.tsx', `export default () => { const s = (e) => { e.preventDefault(); setDone(true); };
      return <motion.form onSubmit={s}><input type="email" /><button type="submit" className="px-4 bg-[hsl(var(--brand-primary))]">Unirme</button></motion.form>; };`],
    ['src/components/sections/RealForm.tsx', `export default () => <form onSubmit={async () => { await supabase.from('waitlist').insert({ email }); }}><input type="email" /></form>;`],
    ['src/components/sections/Search.tsx', `export default () => <form onSubmit={(e) => e.preventDefault()}><input type="search" /></form>;`],
    ['src/components/sections/FilmHero.tsx', `export default () => <section><div className="fixed inset-0 z-20">x</div>
      <ProductIllustration piece="payment" title="Pago" detail="$28.00 MXN · Visa ···4521" />
      <ProductIllustration piece="notification" title="Tu lugar te espera" />
      <Notice title="Pagado" detail="Cobro de 45.00 MXN" /></section>;`],
  ]);
  const r = lintCounts(lintFiles(files).violations);
  assert.equal(r['fake-form'], 1, 'sólo la lista de espera; el que inserta y el buscador no');
  assert.equal(r['scene-fixed'], 1);
  assert.equal(r['simulated-data'], 2);
  assert.equal(r['illustration-feature'], 1, 'notificaciones no las nombró el cliente');
});

test('barra de desplazamiento con el estilo de la dirección', () => {
  const md = (id, h) => [`- **Art direction:** ${id}@1`, `- **Headings:** ${h}`,
    '| `--brand-bg` | `160 40% 5%` |', '| `--brand-fg` | `150 15% 93%` |', '| `--brand-primary` | `142 72% 42%` |',
    '| `--brand-accent` | `0 72% 51%` |', '| `--brand-muted` | `150 12% 50%` |'].join('\n');
  const cine = buildThemeFile(md('dark-cinematic', 'Unbounded'));
  assert.match(cine, /::-webkit-scrollbar \{ width: 8px;/);
  assert.match(cine, /::-webkit-scrollbar-thumb \{ background: hsl\(var\(--brand-primary\) \/ 0\.75\); border-radius: 9999px;/);
  assert.match(cine, /scrollbar-color: hsl\(var\(--brand-primary\)/);
  const geo = buildThemeFile(md('bold-geometric', 'Anton'));
  assert.match(geo, /width: 12px;/);
  assert.match(geo, /border-radius: 0px;/);
});

test('kit: la película se ofrece en la cinematográfica; la ilustración sólo con producto digital y funciones', () => {
  const base = { request: 'x', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION };
  const rows = [1, 2, 3].map((n) => `| https://x.test/${n}.jpg | gallery | | CLIENTE |`).join('\n');
  const cine = offeredKitPieces({ ...base, direction: 'dark-cinematic', designMd: `${CINE}\n## Client photos\n\n| URL | Role | Note | Origin |\n| --- | --- | --- | --- |\n${rows}\n` }).map((p) => p.id);
  assert.ok(cine.includes('escena/ScrollScenes'), 'con 3 fotos propias, la película se ofrece');
  assert.ok(cine.includes('escena/ProductIllustration'));
  // R8a: sin material para 3 momentos (VSMX) ya no se ofrece sola; sí si el pedido la describe.
  assert.ok(!offeredKitPieces({ ...base, direction: 'dark-cinematic', designMd: CINE }).map((p) => p.id).includes('escena/ScrollScenes'));
  assert.ok(offeredKitPieces({ ...base, request: 'quiero una película de escenas', direction: 'dark-cinematic', designMd: CINE }).map((p) => p.id).includes('escena/ScrollScenes'));
  const swiss = offeredKitPieces({ ...base, direction: 'minimal-swiss', designMd: '- **Art direction:** minimal-swiss@1\n- **Digital product:** no' }).map((p) => p.id);
  assert.ok(!swiss.includes('escena/ScrollScenes'));
  assert.ok(!swiss.includes('escena/ProductIllustration'));
});
