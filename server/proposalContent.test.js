import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ganttRows, deliverables, sectionNumbers, longDate, shortDateUpper, PAYMENT_NOTE, NEXT_STEPS, includedComponents } from './proposalContent.js';
import { DEFAULT_COMPONENTS, COMPONENTS } from '../src/utils/proposalPricing.js';

const ALL = DEFAULT_COMPONENTS;                                     // propuesta NUEVA: 3 piezas
const SENT = { ...ALL, mejoras: true, capacitacion: true };         // propuesta ya enviada con las 5 (se queda igual)
const NONE_EXTRA = { ...ALL, anuncios: false, mejoras: false, capacitacion: false };

test('C1 cronograma de una propuesta ya enviada con las 5 piezas = las filas de la cotización de Oribela', () => {
  const rows = ganttRows(SENT);
  assert.deepEqual(rows.map((r) => r.label), ['Diagnóstico y plan de acción', 'Página web', 'Sistema NEBU', 'Anuncios: lanzamiento', 'Anuncios: entrenamiento Meta', 'Mejoras, pruebas y medición', 'Capacitación en IA', 'Reporte y junta mensual', 'Entrega completa y decisión']);
  assert.deepEqual(rows.find((r) => r.label === 'Anuncios: lanzamiento'), { label: 'Anuncios: lanzamiento', kind: 'hito', cells: [7] });
  assert.deepEqual(rows.find((r) => r.label === 'Capacitación en IA').cells, [1, 5, 9]);
  assert.deepEqual(rows.at(-1).cells, [12]);
});

test('C1b propuesta nueva: cronograma y «qué recibes» sin mejoras ni capacitación', () => {
  assert.deepEqual(ganttRows(ALL).map((r) => r.label), ['Diagnóstico y plan de acción', 'Página web', 'Sistema NEBU', 'Anuncios: lanzamiento', 'Anuncios: entrenamiento Meta', 'Reporte y junta mensual', 'Entrega completa y decisión']);
  assert.ok(!/Mejoras|Capacitación/.test(JSON.stringify(deliverables(ALL))));
  assert.ok(/Mejoras, pruebas y medición/.test(JSON.stringify(deliverables(SENT))));
  assert.equal(includedComponents({ web: true }).map((c) => c.key).join(), 'web,sistema,anuncios');
});

test('C2 lo que no se vendió NO sale en el cronograma ni en «qué recibes»; lo fijo siempre sale', () => {
  const labels = ganttRows(NONE_EXTRA).map((r) => r.label);
  assert.ok(!labels.some((l) => /Anuncios|Mejoras|Capacitación/.test(l)));
  assert.ok(labels.includes('Diagnóstico y plan de acción') && labels.includes('Reporte y junta mensual') && labels.includes('Entrega completa y decisión'));
  const text = deliverables(NONE_EXTRA).map((r) => r.join(' ')).join('\n');
  assert.ok(!/Anuncios|Mejoras|anuncios/.test(text));
  assert.ok(/Web terminada/.test(text) && /Primera demo del sistema/.test(text));
  assert.equal(deliverables(NONE_EXTRA).length, 7);
  assert.ok(deliverables(NONE_EXTRA).every(([, que]) => que.trim().length > 0));
});

test('C3 sin la web ni el sistema, ninguna fila queda vacía', () => {
  const rows = deliverables({ web: false, sistema: false, anuncios: false, mejoras: false, capacitacion: false });
  assert.ok(rows.every(([cuando, que]) => cuando && que.trim().length > 0));
});

test('C4b los métodos de pago son transferencia y tarjeta (sin efectivo)', () => {
  assert.ok(/transferencia bancaria o tarjeta/.test(PAYMENT_NOTE));
  assert.ok(!/efectivo/i.test(PAYMENT_NOTE));
});

test('C4 NADA de la garantía de devolución de Oribela, y la mensualidad de después se renegocia', () => {
  const all = [JSON.stringify(deliverables(ALL)), PAYMENT_NOTE, NEXT_STEPS('x').join(' '), JSON.stringify(COMPONENTS)].join(' ');
  assert.ok(!/garant|devoluci/i.test(all));
  assert.ok(!/15,000/.test(all));                                  // el «plan de mejora de $15,000» era de esa cotización
  assert.ok(/mensualidad se define contigo/.test(JSON.stringify(deliverables(ALL))));
});

test('C5 las secciones se numeran sólo si existen, de corrido', () => {
  assert.deepEqual(sectionNumbers({ diagnostico: true, plan: true, pautas: false, cronograma: true, inversion: true, agencia: false, pasos: true }),
    { diagnostico: '01', plan: '02', pautas: null, cronograma: '03', inversion: '04', agencia: null, pasos: '05' });
});

test('C6 fechas en español y piezas incluidas', () => {
  assert.equal(longDate('2026-10-28'), '28 de octubre de 2026');
  assert.equal(shortDateUpper('2026-10-28'), '28 DE OCT.');
  assert.equal(includedComponents({ web: true, anuncios: false, mejoras: true, capacitacion: true }).map((c) => c.key).join(), 'web,sistema,mejoras,capacitacion');
  assert.ok(/^Confirmas la forma de pago antes del 28 de octubre de 2026\.$/.test(NEXT_STEPS('28 de octubre de 2026')[0]));
});
