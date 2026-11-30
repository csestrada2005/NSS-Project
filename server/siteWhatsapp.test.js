import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWhatsapp, whatsappSystemText, WA_MSG } from './siteWhatsapp.js';

test('normalizeWhatsapp: formato internacional, México con 10 dígitos', () => {
  assert.equal(normalizeWhatsapp('+52 55 1234-5678'), '+525512345678');
  assert.equal(normalizeWhatsapp('+1 (415) 555-0100'), '+14155550100');
  assert.equal(normalizeWhatsapp('5512345678'), null);          // sin +
  assert.equal(normalizeWhatsapp('+52 55 1234 567'), null);     // México con 9
  assert.equal(normalizeWhatsapp('+521 55 1234 5678'), null);   // México con 11
  assert.equal(normalizeWhatsapp('+0123456789'), null);
  assert.equal(normalizeWhatsapp(''), null);
  assert.equal(normalizeWhatsapp(52), null);
});

test('whatsappSystemText: con número da el enlace; sin número manda cannot y no hay número', () => {
  const on = whatsappSystemText('+525512345678');
  assert.match(on, /wa\.me\/525512345678\?text=/);
  assert.match(on, /Only when the owner asks/);
  assert.doesNotMatch(on, /pedidos_whatsapp/);
  const off = whatsappSystemText(null, { dbReady: true });
  assert.ok(off.includes(WA_MSG.missing));
  assert.doesNotMatch(off, /wa\.me\/\d/);
  assert.match(off, /pedidos_whatsapp/);
  assert.match(off, /never creates tables/);   // botón de contacto: sin tablas
  assert.match(off, /Only for an ORDER from the cart/);
});
