import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProposalPdf } from './proposalPdf.js';

// El PDF REAL (con la letra y el logo reales), leído de vuelta con pdfjs para comprobar qué dice.
const pdfjsUrl = new URL('../node_modules/pdfjs-dist/legacy/build/pdf.mjs', import.meta.url).href;

async function textOf(buf) {
  const pdfjs = await import(pdfjsUrl);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' '));
  }
  return pages;
}

const base = {
  client_contact: 'Omar', client_company: 'Oribela', client_email: 'omar@oribela.com', promo_monthly: 37000, list_monthly: 45500, valid_days: 5,
  components: { web: true, sistema: true, anuncios: true, mejoras: true, capacitacion: true },
  diagnosis_said: 'Tu página no vende\nQuieres un solo sistema', diagnosis_analysis: 'La página es el cuello de botella', ads_plan: 'Arrancamos con $500 USD', agency_note: 'Puedes mantener a tu agencia.',
};
const build = (proposal) => buildProposalPdf({ proposal, preparedBy: 'Josep', sentOn: '2026-10-21', validUntil: '2026-10-28' });

test('F1 el PDF es un PDF válido de varias páginas con las cifras EXACTAS de la cotización de Oribela y su vigencia', async () => {
  const buf = await build(base);
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  const pages = await textOf(buf);
  assert.ok(pages.length >= 3 && pages.length <= 5, `páginas: ${pages.length}`);
  const all = pages.join(' ');
  for (const t of ['Plan NEBU', 'para Oribela', 'Omar · Oribela', '21 de octubre de 2026', 'miércoles 28 de octubre de 2026', 'Lo que nos platicaste', 'Semana por semana',
    '3 pagos de $37,000 + IVA', '2 pagos de $55,500 + IVA', '$88,800 + IVA', '$22,200 + IVA', '3 pagos de $45,500 + IVA', '2 pagos de $68,250 + IVA', '$109,200 + IVA', '$27,300 + IVA',
    'SI PAGAS ANTES DEL 28 DE OCT.', '$8,500 + IVA', 'transferencia bancaria o tarjeta', 'Josep · NEBU Studio', 'Cotización para Oribela']) assert.ok(all.includes(t), t);
  assert.ok(!/garant|devoluci/i.test(all), 'la garantía NO va');
  assert.ok(!all.includes('15,000'));
});

test('F2 sólo lo vendido: sin anuncios, mejoras ni capacitación no aparecen en ninguna parte; sin diagnóstico ni agencia no hay esas secciones', async () => {
  const all = (await textOf(await build({ ...base, components: { web: true, sistema: true, anuncios: false, mejoras: false, capacitacion: false }, diagnosis_said: '', diagnosis_analysis: '', ads_plan: '', agency_note: '' }))).join(' ');
  assert.ok(!/Anuncios:|Estrategia, creación|Mejoras tecnol|Mejoras, pruebas|Capacitación en IA|Plan de pautas|Entrenamiento de Meta|Anuncios lanzados/i.test(all));
  assert.ok(!/DIAGNÓSTICO|TU AGENCIA ACTUAL/.test(all));
  assert.ok(all.includes('01 / QUÉ VAMOS A HACER'));
  assert.ok(all.includes('Página web') && all.includes('Sistema NEBU'));
});

test('F3 con anuncios SIEMPRE se avisa que la inversión en anuncios no está incluida (aunque el vendedor no escribiera pautas)', async () => {
  const all = (await textOf(await build({ ...base, ads_plan: '' }))).join(' ');
  assert.ok(all.includes('no está incluida en la mensualidad'));
});

test('F4 texto largo y raro no rompe: empresa enorme, emoji, muchas líneas de diagnóstico → sigue siendo un PDF y sin emoji', async () => {
  const many = Array.from({ length: 60 }, (_, i) => `Punto ${i} 🚀 de la llamada con acentos ñ á é í ó ú y mucho texto para que ocupe varias líneas en la hoja de la propuesta`).join('\n');
  const buf = await build({ ...base, client_company: 'Panadería La Esperanza del Valle de Puebla y Cholula S.A. de C.V.', diagnosis_said: many, diagnosis_analysis: many });
  const pages = await textOf(buf);
  assert.ok(pages.length > 4);
  assert.ok(!pages.join(' ').includes('🚀'));
  assert.ok(pages.join(' ').includes('Punto 59'));
});

test('F5 el logo del búho viaja DENTRO del PDF (una imagen en la primera página); sin logo no hay imagen', async () => {
  const withLogo = await build(base);
  assert.ok(withLogo.toString('latin1').includes('/Subtype /Image'));
  const without = await buildProposalPdf({ proposal: base, preparedBy: 'Josep', sentOn: '2026-10-21', validUntil: '2026-10-28', logo: null });
  assert.ok(!without.toString('latin1').includes('/Subtype /Image'));
  assert.ok(withLogo.length > without.length + 20000);
});
