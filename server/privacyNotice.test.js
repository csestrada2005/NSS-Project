import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ownPrivacyTarget, effectivePrivacyUrl, withPrivacyFixes } from '../src/utils/privacyNotice.js';
import { prePublishCheck, publishedClaims } from '../src/utils/siteData.js';

// Archivos REALES del proyecto de agenda generado por Wyrd (7-nov): aviso dentro del sitio, id="privacidad", año solo, privacyUrl pegado a mano.
const fx = (n) => readFileSync(new URL(`./fixtures/agenda-privacy/${n}`, import.meta.url), 'utf8');
const NOTICE = 'src/components/sections/PrivacyNoticeSection.tsx';
const SITE_TS = 'src/data/site.ts';
const files = () => ({ [NOTICE]: fx('PrivacyNoticeSection.tsx'), 'src/components/layout/Footer.tsx': fx('Footer.tsx'), [SITE_TS]: fx('site.ts') });

test('M1: el sitio trae su propio aviso (#privacidad) y el campo vacío deja de bloquear', () => {
  assert.equal(ownPrivacyTarget(files()), '#privacidad');
  assert.equal(effectivePrivacyUrl(null, files()), '#privacidad');
});

test('M2: un aviso del dueño (PDF) no se toca', () => {
  assert.equal(effectivePrivacyUrl('https://priority.mx/aviso.pdf', files()), 'https://priority.mx/aviso.pdf');
});

test('M3: la dirección privada del estudio (nebustudio.app/studio/…) no vale; se usa el aviso del sitio', () => {
  const bad = 'https://nebustudio.app/studio/5ba156d8-221d-4dd6-8b5d-9565dbacfc19#privacidad';
  assert.equal(effectivePrivacyUrl(bad, files()), '#privacidad');
  assert.equal(effectivePrivacyUrl(bad, {}), null);
  const out = withPrivacyFixes(files());
  assert.match(out[SITE_TS], /privacyUrl: "#privacidad" as string \| null/);
  assert.doesNotMatch(out[SITE_TS], /nebustudio/);
});

test('M5: «Última actualización: 2025.» pasa a la fecha de hoy; fecha ya completa no se toca', () => {
  const out = withPrivacyFixes(files(), new Date(2026, 10, 9));
  assert.match(out[NOTICE], /Última actualización: 9 de noviembre de 2026\./);
  const done = { 'src/components/A.tsx': '<p>Última actualización: 3 de enero de 2026.</p>' };
  assert.equal(withPrivacyFixes(done)['src/components/A.tsx'], done['src/components/A.tsx']);
  assert.match(withPrivacyFixes({ 'src/components/B.tsx': '<p>Last updated: 2025.</p>' }, new Date(2026, 10, 9))['src/components/B.tsx'], /Last updated: November 9, 2026\./);
});

test('M4: la página del aviso no genera «afirmaciones»; un «envío gratis» en el inicio sí (F2)', () => {
  const data = { stated: [] };
  const map = new Map(Object.entries(files()));
  assert.deepEqual(publishedClaims(map, data), []);
  map.set('src/pages/Index.tsx', 'export default () => <p>Envío gratis en todos tus pedidos</p>;');
  assert.ok(publishedClaims(map, data).length > 0);
});

test('F1/F3: sin formulario ni aviso no cambia nada; texto ajeno no se toca', () => {
  assert.equal(ownPrivacyTarget({ 'src/components/A.tsx': '<a href="https://instagram.com/x">ig</a>' }), null);
  const f = { 'src/components/A.tsx': '<p>Hola</p>' };
  assert.deepEqual(withPrivacyFixes(f), f);
});

test('el publicar deja de pedir aviso cuando el sitio ya trae el suyo', () => {
  const site = JSON.stringify({ version: 1, lang: 'es', name: 'T', tagline: 'x', phone: '5512345678', whatsapp: '5512345678', email: 'a@b.mx', address: { street: 'C 1', city: 'X', country: 'México' }, hours: [{ days: 'L', open: '10:00', close: '18:00' }], social: { instagram: 'x' }, logo: '/l.png', privacyUrl: null, notApplicable: [], products: [], stated: [] });
  const mk = (extra) => new Map([['src/data/site.json', site], ['src/components/sections/F.tsx', '<form></form>'], ...Object.entries(extra)]);
  assert.equal(prePublishCheck(mk({}))?.privacyMissing, true);
  assert.notEqual(prePublishCheck(mk(files()))?.privacyMissing, true);
});
