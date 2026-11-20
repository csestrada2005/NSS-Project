import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schemesFor, proposalPricing, addBusinessDays, addMonths, scopeText, DEFAULT_COMPONENTS } from '../src/utils/proposalPricing.js';

// La cotización de Oribela (21 oct 2026) es la prueba de que la regla es la correcta: promo $37,000 y lista $45,500.
test('P1 las cifras de la cotización de Oribela salen EXACTAS de las dos mensualidades', () => {
  const p = proposalPricing({ promo: 37000, list: 45500 });
  assert.deepEqual([p.promo.tres.each, p.promo.dos.each, p.promo.contado.total, p.promo.contado.saves], [37000, 55500, 88800, 22200]);
  assert.deepEqual([p.list.tres.each, p.list.dos.each, p.list.contado.total, p.list.contado.saves], [45500, 68250, 109200, 27300]);
  assert.equal(p.monthlySavings, 8500);
});

test('P2 los precios del Plan NEBU (promo 25,000 / lista 30,000)', () => {
  const p = proposalPricing({ promo: 25000, list: 30000 });
  assert.deepEqual(p.promo.tres, { payments: 3, each: 25000, total: 75000 });
  assert.deepEqual(p.promo.dos, { payments: 2, each: 37500, total: 75000 });
  assert.deepEqual(p.promo.contado, { payments: 1, each: 60000, total: 60000, saves: 15000 });
  assert.deepEqual([p.list.dos.each, p.list.contado.total, p.list.contado.saves], [45000, 72000, 18000]);
  assert.equal(p.monthlySavings, 5000);
});

test('P3 una mensualidad que no divide exacto se redondea a centavos; una inválida lanza', () => {
  assert.equal(schemesFor(24999.99).dos.each, 37499.99);       // 74999.97 / 2 = 37499.985
  for (const bad of [0, -1, NaN, 'x', undefined]) assert.throws(() => schemesFor(bad));
});

test('P4 días hábiles: salta sábado y domingo', () => {
  assert.equal(addBusinessDays(new Date(2026, 9, 21), 5), '2026-10-28');   // miércoles 21 → miércoles 28 (el caso de Oribela)
  assert.equal(addBusinessDays(new Date(2026, 10, 6), 1), '2026-11-09');   // viernes → lunes
  assert.equal(addBusinessDays(new Date(2026, 10, 7), 1), '2026-11-09');   // sábado → lunes
  assert.equal(addBusinessDays(new Date(2026, 10, 3), 0), '2026-11-03');
});

test('P5 meses: el 31 de enero + 1 mes = fin de febrero; 3 meses desde el 3 de nov = 3 de feb', () => {
  assert.equal(addMonths(new Date(2027, 0, 31), 1), '2027-02-28');
  assert.equal(addMonths(new Date(2026, 10, 3), 3), '2027-02-03');
  assert.equal(addMonths(new Date(2026, 10, 30), 3), '2027-02-28');
});

test('P6 el alcance lista sólo lo incluido', () => {
  assert.match(scopeText(DEFAULT_COMPONENTS), /Página web, Sistema NEBU con IA, Anuncios\./);
  assert.doesNotMatch(scopeText(DEFAULT_COMPONENTS), /Mejoras|Capacitación/);
  // propuesta ya enviada con las 5: se conserva
  const t = scopeText({ ...DEFAULT_COMPONENTS, anuncios: false, mejoras: true, capacitacion: false });
  assert.doesNotMatch(t, /Anuncios|Capacitación/);
  assert.match(t, /Mejoras tecnológicas/);
});
