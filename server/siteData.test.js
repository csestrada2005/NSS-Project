import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'esbuild';
import {
  factsStatedIn, droppedFacts, brandNameFor, isGenericName, buildSiteData, pendingFields,
  renderSiteTs, withSiteData, siteDataFiles, SITE_FACT_TSX, SITE_JSON, SITE_TS, SITE_FACT, pendingLabel,
} from '../src/utils/siteData.js';
import { lintFiles } from '../src/utils/directionLint.js';
import { requiredRecipes, formsWithoutStorage } from '../src/utils/requiredRecipes.js';
import { dropConfigSteps } from '../src/utils/configStepGuard.js';

// K2 (2026-10-16): datos del negocio reales o pendientes, nunca inventados.
// Pan de Casa (7aee7aa7) salió con calle, teléfono, horario y WhatsApp falsos.

const PAN = 'Sitio de una sola página para una panadería artesanal llamada Pan de Casa, en Guadalajara. Secciones: portada, nuestros panes, quiénes somos y contacto.';
const INVENTED = {
  address: { street: 'Calle Libertad 348', city: 'Guadalajara', country: 'México' },
  phone: '+52 33 1234 5678',
  whatsapp: '+52 33 1234 5678',
  email: 'hola@pandecasa.mx',
  hours: [{ days: 'Lun–Vie', open: '7:00', close: '20:00' }],
  social: { instagram: 'https://instagram.com/pandecasa' },
};

test('F-1: un pedido sin datos de contacto → todo pendiente, nada de lo que inventó la IA', () => {
  const kept = factsStatedIn(PAN, INVENTED);
  assert.equal(kept.phone, null);
  assert.equal(kept.whatsapp, null);
  assert.equal(kept.email, null);
  assert.equal(kept.address.street, null);
  assert.equal(kept.address.city, 'Guadalajara'); // la ciudad sí está en el pedido
  assert.equal(kept.address.country, null);
  assert.equal(kept.hours, null);
  assert.equal(kept.social.instagram, null);
  assert.deepEqual(droppedFacts(INVENTED, kept).sort(), ['email', 'hours', 'instagram', 'phone', 'street', 'whatsapp'].sort());
  const ts = renderSiteTs(buildSiteData({ name: 'Pan de Casa', tagline: 'x', facts: kept, lang: 'es' }));
  assert.match(ts, /phone: null as string \| null/);
  assert.doesNotMatch(ts, /555|1234 5678|example\.com|Calle Libertad/);
});

test('F-2: lo que el pedido sí escribe se conserva', () => {
  const prompt = 'Panadería Lupita, tel. 81 1234 5678, WhatsApp 81 8765 4321, correo hola@lupita.mx, ' +
    'en Av. Juárez 120, Monterrey, México. Abrimos de 8:00 a 19:00. Instagram @panlupita';
  const kept = factsStatedIn(prompt, {
    phone: '+52 81 1234 5678', whatsapp: '+52 81 8765 4321', email: 'hola@lupita.mx',
    address: { street: 'Av. Juárez 120', city: 'Monterrey', country: 'México' },
    hours: [{ days: 'Lun–Sáb', open: '8:00', close: '19:00' }],
    social: { instagram: 'https://instagram.com/panlupita', facebook: 'https://facebook.com/panlupita2' },
  });
  assert.equal(kept.phone, '+52 81 1234 5678');
  assert.equal(kept.whatsapp, '+52 81 8765 4321');
  assert.equal(kept.email, 'hola@lupita.mx');
  assert.equal(kept.address.street, 'Av. Juárez 120');
  assert.equal(kept.address.country, 'México');
  assert.equal(kept.hours.length, 1);
  assert.equal(kept.social.instagram, 'https://instagram.com/panlupita');
  assert.equal(kept.social.facebook, null); // otra cuenta: inventada
});

test('F-3: la IA devuelve un teléfono que no está en el pedido → se descarta', () => {
  const kept = factsStatedIn('Tel. 81 1234 5678', { phone: '+52 33 9999 0000' });
  assert.equal(kept.phone, null);
});

test('nombre: el del pedido si lo escribe; si no, el del proyecto; genérico → pendiente', () => {
  assert.equal(brandNameFor({ prompt: PAN, aiName: 'Pan de Casa', projectName: 'Prueba 3' }), 'Pan de Casa');
  assert.equal(brandNameFor({ prompt: 'una panadería en Guadalajara', aiName: 'Migajas', projectName: 'Lupita' }), 'Lupita');
  assert.equal(brandNameFor({ prompt: 'una panadería', aiName: 'Migajas', projectName: 'Mi sitio' }), null);
  for (const n of ['Prueba 3', 'Mi sitio', 'Proyecto nuevo', 'test', 'Untitled', 'demo-2', '123']) assert.equal(isGenericName(n), true, n);
  for (const n of ['Pan de Casa', 'Fisio Norte', 'Lupita']) assert.equal(isGenericName(n), false, n);
});

test('pendientes: lo que falta, sin los "No aplica"', () => {
  const data = buildSiteData({ name: null, tagline: 't', facts: factsStatedIn(PAN, INVENTED), lang: 'es' });
  assert.deepEqual(pendingFields(data), ['name', 'phone', 'whatsapp', 'email', 'address', 'hours', 'social', 'logo']);
  data.notApplicable = ['address', 'hours'];
  assert.deepEqual(pendingFields(data), ['name', 'phone', 'whatsapp', 'email', 'social', 'logo']);
  assert.equal(pendingLabel('phone', 'es'), 'Tu teléfono');
  assert.equal(pendingLabel('phone', 'en'), 'Your phone');
});

test('site.ts y SiteFact.tsx generados compilan (TSX válido)', async () => {
  const data = buildSiteData({ name: 'Pan de Casa', tagline: 'x', facts: factsStatedIn(PAN, INVENTED), lang: 'es' });
  await transform(renderSiteTs(data), { loader: 'ts' });
  const out = await transform(SITE_FACT_TSX, { loader: 'tsx', jsx: 'automatic' });
  // Sin enlace para un pendiente: el href sólo existe en la rama del dato real.
  // Sin enlace para un pendiente: el <a> sólo existe con valor real.
  assert.match(SITE_FACT_TSX, /if \(value\) \{/);
  assert.match(SITE_FACT_TSX, /if \(!IN_PREVIEW\) return null;/); // botón con dato pendiente: no se publica
  assert.match(SITE_FACT_TSX, /buttonVariants\(\{ variant: buttonVariant/);
  assert.doesNotMatch(SITE_FACT_TSX, /opacity: 0\.7/);
  assert.match(SITE_FACT_TSX, /\[Tu teléfono\]/);
  assert.match(SITE_FACT_TSX, /\[Your phone\]/);
  assert.match(SITE_FACT_TSX, /if \(!s\.address\.street \|\| !s\.address\.city\) return null;/); // sin dirección, sin mapa
  assert.ok(out.code.length > 0);
});

test('withSiteData: lo que la IA escribe en los archivos de datos se descarta y se regenera', () => {
  const data = buildSiteData({ name: 'Pan de Casa', tagline: 'x', facts: factsStatedIn(PAN, {}), lang: 'es' });
  // Un proyecto nuevo nace con el catálogo y su archivo de ejemplos (K4).
  const original = siteDataFiles(data, { withExamples: true });
  const modified = new Map(original);
  modified.set(SITE_TS, "export const siteInfo = { phone: '+52 33 1234 5678' };");
  modified.set(SITE_JSON, '{"version":1,"phone":"+52 33 1234 5678"}');
  const { files, discarded } = withSiteData(modified, original);
  assert.deepEqual(discarded.sort(), [SITE_JSON, SITE_TS].sort());
  assert.equal(files.get(SITE_TS), original.get(SITE_TS));
  assert.equal(files.get(SITE_JSON), original.get(SITE_JSON));
  // Carril simple: un mapa con sólo el archivo tocado no gana archivos de datos.
  const lone = withSiteData(new Map([['src/pages/Index.tsx', 'x']]), original);
  assert.deepEqual([...lone.files.keys()], ['src/pages/Index.tsx']);
  // Proyecto viejo (sin site.json): no se toca.
  const legacy = withSiteData(new Map([[SITE_TS, 'old']]), new Map([[SITE_TS, 'old']]));
  assert.equal(legacy.files.get(SITE_TS), 'old');
  // K4, sin migrar (Samuel): un proyecto con site.json pero sin catálogo no gana archivos del catálogo.
  const noCatalog = new Map([...original].filter(([p]) => !p.startsWith('src/data/catalog')));
  const kept = withSiteData(new Map([['src/pages/Index.tsx', 'x']]), noCatalog);
  assert.deepEqual([...kept.files.keys()], ['src/pages/Index.tsx']);
});

test('el plan no puede escribir los archivos de datos (sólo en proyectos con site.json)', () => {
  const steps = [SITE_JSON, SITE_TS, SITE_FACT, 'src/pages/Index.tsx'].map((p, i) => ({ order: i + 1, file_path: p, requires_steps: [] }));
  assert.deepEqual(dropConfigSteps(steps, 'x', { siteData: true }).dropped.sort(), [SITE_FACT, SITE_JSON, SITE_TS].sort());
  assert.deepEqual(dropConfigSteps(steps, 'x').dropped, []);
});

const DESIGN = '- **Art direction:** soft-organic@1\n';
const lintOf = (code) => lintFiles(new Map([
  ['DESIGN.md', DESIGN], ['src/components/SiteFact.tsx', SITE_FACT_TSX], ['src/components/sections/Contact.tsx', code],
])).violations.map((v) => v.rule);

const lintAt = (path, code) => lintFiles(new Map([
  ['DESIGN.md', DESIGN], ['src/components/SiteFact.tsx', SITE_FACT_TSX], [path, code],
])).violations.map((v) => v.rule);

test('lint: pendiente a mano, valores falsos y enlaces a mano; una etiqueta mono NO es un pendiente', () => {
  assert.ok(lintOf('export const C = () => <p>[Tu teléfono]</p>;').includes('pending-literal'));
  assert.ok(lintOf('export const C = () => <p>[Your email]</p>;').includes('pending-literal'));
  assert.ok(lintOf('export const C = () => <p>+1 (555) 000-0000</p>;').includes('fake-contact'));
  assert.ok(lintOf("export const C = () => <a href='tel:+523312345678'>x</a>;").includes('contact-link'));
  assert.ok(lintOf('export const C = () => <a href="https://wa.me/523312345678">x</a>;').includes('contact-link'));
  const mono = lintAt('src/components/sections/HeroSection.tsx', 'import { MonoLabel } from "@/kits/firma/MonoLabel";\nexport const C = () => <MonoLabel>[ SCROLL ↓ ]</MonoLabel>;');
  assert.ok(!mono.includes('pending-literal'));
  assert.ok(mono.includes('mono-brackets'));
  assert.ok(mono.includes('scroll-hint'));
  assert.deepEqual(lintOf('import { SiteFact } from "@/components/SiteFact";\nexport const C = () => <SiteFact field="phone" />;'), []);
});

test('"contacto" a secas ya no pide formulario ni base; "formulario de contacto" sí', () => {
  assert.ok(!requiredRecipes({ request: PAN }).ids.includes('nebu-public-form-safe'));
  assert.equal(formsWithoutStorage(PAN, []), null);
  assert.ok(requiredRecipes({ request: 'Agrega un formulario de contacto' }).ids.includes('nebu-public-form-safe'));
  assert.ok(requiredRecipes({ request: 'Add a contact form' }).ids.includes('nebu-public-form-safe'));
});

// Pan de Casa 8fcddc69 (2026-10-16): la IA dibujó la flecha a mano (SVG que rebota,
// etiqueta "Nuestros panes"); la regla vieja sólo buscaba "scroll" en MonoLabel.
const HERO_PAN = `import { motion } from 'framer-motion';
import { BrandPhoto } from '@/kits/escena/BrandPhoto';
export function HeroSection() {
  return (
    <section className="relative min-h-screen">
      <div className="absolute inset-0 w-full h-full">
        <BrandPhoto src="https://images.unsplash.com/x" alt="pan" className="w-full h-full object-cover" loading="eager" />
      </div>
      <motion.a href="#panes" className="mt-10 flex flex-col">
        <span>Nuestros panes</span>
        <motion.svg viewBox="0 0 24 24" animate={{ y: [0, 6, 0] }} transition={{ repeat: Infinity, duration: 1.8 }}>
          <line x1="12" y1="5" x2="12" y2="19" />
          <polyline points="19 12 12 19 5 12" />
        </motion.svg>
      </motion.a>
    </section>
  );
}`;

test('flecha de scroll por construcción (rebote + flecha SVG) y velo que falta, en el hero real', () => {
  const rules = lintAt('src/components/sections/HeroSection.tsx', HERO_PAN);
  assert.equal(rules.filter((r) => r === 'scroll-hint').length, 2);
  assert.ok(rules.includes('photo-veil'));
  const svgStart = HERO_PAN.indexOf('<motion.svg');
  const svgEnd = HERO_PAN.indexOf('</motion.svg>') + '</motion.svg>'.length;
  const fixed = (HERO_PAN.slice(0, svgStart) + HERO_PAN.slice(svgEnd))
    .replace('loading="eager" />', 'loading="eager" veil="left" />');
  // Sin la flecha y con velo: limpio. El enlace "Nuestros panes" se queda.
  assert.deepEqual(lintAt('src/components/sections/HeroSection.tsx', fixed), []);
  assert.match(fixed, /href="#panes"/);
});

test('un ChevronDown fuera del hero (acordeón) no es un indicador de scroll', () => {
  const acc = 'import { ChevronDown } from "lucide-react";\nexport const A = () => <button><ChevronDown className="h-4 w-4" /></button>;';
  assert.ok(!lintAt('src/components/sections/FaqSection.tsx', acc).includes('scroll-hint'));
  assert.ok(lintAt('src/components/sections/HeroSection.tsx', acc).includes('scroll-hint'));
});
