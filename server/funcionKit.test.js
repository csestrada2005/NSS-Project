import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIT_PIECES } from '../src/services/kits/catalog.js';
import { FUNCION_BY_FUNCTION } from '../src/services/kits/funcion.js';
import { offeredKitPieces, buildKitContractsNote } from '../src/utils/kitMaterialize.js';
import { FIRMA_BY_DIRECTION } from '../src/services/kits/catalog.js';
import { lintFiles, lintCounts, lintRepairMessage } from '../src/utils/directionLint.js';
import { functionKindOf } from '../src/utils/briefComposition.js';
import { prePublishCheck, collectsPersonalData, buildSiteData, renderSiteTs } from '../src/utils/siteData.js';

// 6E · E-A: piezas de función ofrecidas según lo que hace el negocio, formulario escrito a mano rechazado, aviso de privacidad bloqueante.
const DESIGN = (fn) => `- **Art direction:** warm-institutional@1\n- **Design direction:** warm-institutional\n\n## Composition\n\n- **Hero protagonist:** logo — x.\n- **Signature:** none (x).\n- **Business function:** ${fn} — x\n`;
const offered = (fn) => offeredKitPieces({ direction: 'warm-institutional', request: 'Landing', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION, designMd: DESIGN(fn) }).map((p) => p.id);

test('E-A: lead_form ofrece las 5 piezas de función; las otras tres funciones solo el botón fijo', () => {
  const lead = offered('lead_form').filter((id) => id.startsWith('funcion/')).sort();
  assert.deepEqual(lead, [...FUNCION_BY_FUNCTION.lead_form].sort());
  for (const fn of ['whatsapp_order', 'catalog', 'contact_only']) assert.deepEqual(offered(fn).filter((id) => id.startsWith('funcion/')), ['funcion/StickyCta'], fn);
  assert.equal(functionKindOf(DESIGN('lead_form')), 'lead_form');
  assert.equal(functionKindOf('sin composición'), null);
});

test('E-A: el contrato del Architect dice que el formulario usa LeadForm, con los chips y sin <select>', () => {
  const note = buildKitContractsNote(offeredKitPieces({ direction: 'warm-institutional', request: '', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION, designMd: DESIGN('lead_form') }), new Map(), 'src/kits/manifest.json', KIT_PIECES);
  assert.match(note, /funcion\/LeadForm/);
  assert.match(note, /Never a hand-written <form> or <select>/);
  assert.match(DESIGN('lead_form').length > 0 ? KIT_PIECES.find((p) => p.id === 'funcion/LeadForm').contract.where : '', /ONE array/);
});

const site = (extra = {}) => new Map([['DESIGN.md', DESIGN('lead_form')], ['src/components/sections/Contact.tsx', 'export default () => <section id="contacto" />;'], ...Object.entries(extra)]);

test('E-A lint: en un sitio lead_form un <form> o un <select> escrito a mano va a reparación; el kit, el panel y otras funciones no', () => {
  const form = 'export default function F() { return <form><select><option>a</option></select></form>; }';
  const r = lintCounts(lintFiles(site({ 'src/components/sections/LeadFormSection.tsx': form })).violations);
  assert.equal(r['lead-form-handmade'], 1);
  assert.equal(r['lead-select'], 1);
  assert.match(lintRepairMessage({ rule: 'lead-form-handmade' }), /@\/kits\/funcion\/LeadForm/);
  // El formulario del panel de admin y de la zona de clientes tiene el suyo; los kits no se vigilan.
  const ok = lintCounts(lintFiles(site({ 'src/pages/admin/ClientForm.tsx': form, 'src/pages/cliente/Perfil.tsx': form, 'src/kits/funcion/LeadForm.tsx': form })).violations);
  assert.equal(ok['lead-form-handmade'], undefined);
  // Otra función de negocio: un formulario a mano no se juzga aquí.
  const other = new Map([['DESIGN.md', DESIGN('catalog')], ['src/components/sections/F.tsx', form]]);
  assert.equal(lintCounts(lintFiles(other).violations)['lead-form-handmade'], undefined);
});

const withData = (privacyUrl) => ({ ...buildSiteData({ name: 'Priority', tagline: 'x', facts: null, lang: 'es' }), phone: '5512345678', whatsapp: '5512345678', email: 'a@b.mx', address: { street: 'Calle 1', city: 'CDMX', country: 'México' }, hours: [{ days: 'Lun-Vie', open: '09:00', close: '18:00' }], social: { instagram: 'x' }, logo: '/l.png', ...(privacyUrl ? { privacyUrl } : {}) });
const sitePublic = (data) => site({ 'src/data/site.json': JSON.stringify(data) });

test('E-A: un sitio que recoge datos de personas NO se publica sin el aviso de privacidad (bloqueante); con aviso, sí', () => {
  assert.equal(collectsPersonalData(site()), true);
  assert.equal(collectsPersonalData(new Map([['DESIGN.md', DESIGN('catalog')], ['src/components/sections/A.tsx', 'export default () => <p>hola</p>;']])), false);
  assert.equal(collectsPersonalData(new Map([['src/pages/admin/X.tsx', '<form></form>'], ['src/components/ui/input.tsx', '<form>']])), false);
  const blocked = prePublishCheck(sitePublic(withData(null)));
  assert.equal(blocked.kind, 'pending');
  assert.equal(blocked.privacyMissing, true);
  assert.equal(prePublishCheck(sitePublic(withData('https://priority.mx/aviso'))), null);
  // un sitio sin formulario no pide aviso aunque no lo tenga
  const noForm = new Map([['DESIGN.md', DESIGN('contact_only')], ['src/data/site.json', JSON.stringify(withData(null))]]);
  assert.equal(prePublishCheck(noForm), null);
});

test('E-A: el aviso viaja a siteInfo.privacyUrl (que lee el formulario)', () => {
  const ts = renderSiteTs(withData('https://priority.mx/aviso'));
  assert.match(ts, /privacyUrl: "https:\/\/priority\.mx\/aviso" as string \| null/);
  assert.match(renderSiteTs(withData(null)), /privacyUrl: null as string \| null/);
});
