import { test } from 'node:test';
import assert from 'node:assert/strict';
import { functionKindOf } from '../src/utils/briefComposition.js';
import { prePublishCheck, collectsPersonalData, buildSiteData, renderSiteTs } from '../src/utils/siteData.js';

// 6E · E-A: piezas de función ofrecidas según lo que hace el negocio, formulario escrito a mano rechazado, aviso de privacidad bloqueante.
const DESIGN = (fn) => `- **Art direction:** warm-institutional@1\n- **Design direction:** warm-institutional\n\n## Composition\n\n- **Hero protagonist:** logo — x.\n- **Signature:** none (x).\n- **Business function:** ${fn} — x\n`;

const site = (extra = {}) => new Map([['DESIGN.md', DESIGN('lead_form')], ['src/components/sections/Contact.tsx', 'export default () => <section id="contacto" />;'], ...Object.entries(extra)]);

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
