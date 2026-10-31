import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allowedInfra } from '../src/utils/infraLock.js';
import { sheetStatedKeys, statedClaimKeys } from '../src/utils/siteContent.js';
import { sheetFacts, clientSheetText } from '../src/utils/clientSheet.js';

// 6D-Z/Z1 (2026-10-31): la ficha aprobada cuenta como pedido del dueño (base de datos) y solo sus Hechos, con frase que promete,
// desbloquean entregas/pedidos/pagos/reservaciones. Fixture: el DESIGN.md real del check de Priority.
const PRIORITY = readFileSync(new URL('./fixtures/priority/DESIGN.md', import.meta.url), 'utf8');
const PROMISES = ['delivery', 'orders', 'payment-methods', 'reservations'];
const withSheet = (designMd) => new Map([['DESIGN.md', designMd]]);
const request = 'Una landing para Priority, agencia de seguros.';

test('la ficha de Priority permite «data» aunque el mensaje no lo pida', () => {
  const v = allowedInfra({ claims: [], request, files: withSheet(PRIORITY) });
  assert.ok(v.allowed.has('data'));
  assert.ok(v.quoted.some((q) => q.kind === 'data'));
});

test('sin ficha, allowedInfra es idéntico a hoy', () => {
  const v = allowedInfra({ claims: [], request, files: new Map() });
  assert.equal(v.allowed.has('data'), false);
  assert.deepEqual(v.quoted, []);
  const sinSeccion = allowedInfra({ claims: [], request, files: withSheet('# Design\n\nUn formulario de contacto.') });
  assert.equal(sinSeccion.allowed.has('data'), false);
});

test('la ficha de Priority no desbloquea ninguna de las 4 promesas', () => {
  const keys = sheetStatedKeys(PRIORITY);
  for (const k of PROMISES) assert.equal(keys.includes(k), false, k);
});

test('la causa del check: el texto completo sí las desbloqueaba', () => {
  const keys = statedClaimKeys(clientSheetText(PRIORITY));
  assert.ok(PROMISES.some((k) => keys.includes(k)));
});

test('solo se leen los Hechos y sin la etiqueta de origen', () => {
  const facts = sheetFacts(PRIORITY);
  assert.ok(facts.includes('Claim oficial de la marca: Bienestar para tu futuro'));
  assert.equal(facts.some((f) => /derechos reservados/i.test(f)), false);
  assert.equal(facts.some((f) => /\(archivo:|\(cliente\)/.test(f)), false);
});

const fichaCon = (hecho) => `## Ficha del cliente\n\n### Hechos\n- ${hecho} (cliente)\n\n### Pendientes\n- x\n`;

test('un Hecho «Hacemos entregas a domicilio» sí desbloquea entregas (y pedidos)', () => {
  const keys = sheetStatedKeys(fichaCon('Hacemos entregas a domicilio'));
  assert.ok(keys.includes('delivery'));
  assert.ok(keys.includes('orders'));
});

test('«Enviar» y «derechos reservados» sueltos no desbloquean nada; la promesa en otra sección tampoco', () => {
  assert.deepEqual(sheetStatedKeys(fichaCon('El botón de envio debe decir "Enviar"')).filter((k) => PROMISES.includes(k)), []);
  assert.deepEqual(sheetStatedKeys(fichaCon('Línea de derechos reservados')).filter((k) => PROMISES.includes(k)), []);
  const enEstructura = '## Ficha del cliente\n\n### Estructura\n#### 1\n- Hacemos entregas a domicilio (cliente)\n';
  assert.deepEqual(sheetStatedKeys(enEstructura), []);
});

test('sin ficha no hay claves', () => {
  assert.deepEqual(sheetStatedKeys(undefined), []);
  assert.deepEqual(sheetStatedKeys('# Design'), []);
});
