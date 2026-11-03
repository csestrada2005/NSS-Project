// ---------------------------------------------------------------------------
// proposalPdf — el PDF de la propuesta del Plan NEBU con el diseño de la cotización de Oribela (bloque C, 2026-11-03).
//
// Crema, negro y rojo NEBU, letra Poppins, etiquetas rojas «01 / DIAGNÓSTICO», tablas con cabecera negra y cronograma tipo Gantt.
// Los datos salen de la propuesta GUARDADA; los precios, de proposalPricing (la misma cuenta que la pantalla y el correo); lo fijo, de
// proposalContent. Sin garantía de devolución (decisión de Samuel). Devuelve un Buffer.
// ---------------------------------------------------------------------------

import PDFDocument from 'pdfkit';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { proposalPricing, SCHEME_KEYS, MONTHS } from '../src/utils/proposalPricing.js';
import {
  PAYMENT_NOTE, HOSTING_NOTE, NEXT_STEPS, longDate, shortDateUpper, weekdayEs, includedComponents, ganttRows, deliverables, sectionNumbers,
} from './proposalContent.js';

const require = createRequire(import.meta.url);
const FONT_DIR = join(dirname(require.resolve('@fontsource/poppins/package.json')), 'files');
const OWL = join(dirname(fileURLToPath(import.meta.url)), 'assets', 'nebu-owl.png');

const BG = '#f2efeb'; const RED = '#ed0f28'; const BLACK = '#080808'; const GRAY = '#6b6862'; const LINE = '#d8d4cf'; const TINT = '#e8e4df';
const W = 612; const H = 792; const L = 44; const CW = W - 2 * L; const TOP = 98; const BOTTOM = 736;

const mxn = (n) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
const payText = (key, s) => (key === 'tres' ? `3 pagos de ${mxn(s.each)} + IVA` : key === 'dos' ? `2 pagos de ${mxn(s.each)} + IVA` : `${mxn(s.each)} + IVA`);
const SCHEME = {
  tres: { label: '3 pagos mensuales' },
  dos: { label: '2 pagos', sub: 'Mitad al cerrar, mitad al mes 3' },
  contado: { label: 'De contado', sub: '20% de descuento' },
};
// Letras que Poppins no trae (emoji y símbolos) se quitan: saldrían como cuadritos.
const clean = (s) => String(s ?? '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}️‍]/gu, '').replace(/\r/g, '');
const lines = (text) => clean(text).split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

export function buildProposalPdf({ proposal, preparedBy, sentOn, validUntil, logo = OWL }) {
  return new Promise((resolve, reject) => {
    const company = clean(proposal.client_company).trim() || 'tu empresa';
    const doc = new PDFDocument({ size: 'LETTER', margin: 0, autoFirstPage: false, bufferPages: false, info: { Title: `Plan NEBU para ${company}`, Author: 'NEBU Studio', Creator: 'NEBU Studio' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    for (const [name, weight] of [['P4', 400], ['P5', 500], ['P6', 600], ['P7', 700], ['P8', 800]]) doc.registerFont(name, join(FONT_DIR, `poppins-latin-${weight}-normal.woff`));

    let y = TOP;
    let pageNo = 0;

    // Fondo, encabezado y pie de CADA página.
    const chrome = () => {
      pageNo += 1;
      doc.rect(0, 0, W, H).fill(BG);
      if (logo) doc.image(logo, L, 27, { height: 32 });
      doc.font('P8').fontSize(24).fillColor(BLACK).text('NEBU', L + 40, 29, { lineBreak: false });
      doc.font('P6').fontSize(6.5).fillColor(GRAY).text('COTIZACIÓN · PLAN NEBU', L, 40, { width: CW, align: 'right', lineBreak: false });
      doc.moveTo(L, 70).lineTo(W - L, 70).lineWidth(0.7).strokeColor(BLACK).stroke();
      doc.moveTo(L, 70).lineTo(L + 62, 70).lineWidth(2.5).strokeColor(RED).stroke();
      doc.font('P4').fontSize(7).fillColor(GRAY).text(`NEBU Studio · Puebla, México · Cotización para ${company}`, L, 752, { lineBreak: false });
      doc.font('P4').fontSize(7).fillColor(GRAY).text(String(pageNo), L, 752, { width: CW, align: 'right', lineBreak: false });
      y = TOP;
    };
    const newPage = () => { doc.addPage({ size: 'LETTER', margin: 0 }); chrome(); };
    const ensure = (h) => { if (y + h > BOTTOM) newPage(); };

    const measure = (text, { font = 'P4', size = 9.5, width = CW, gap = 2.5 } = {}) => { doc.font(font).fontSize(size); return doc.heightOfString(text, { width, lineGap: gap }); };
    const write = (text, { font = 'P4', size = 9.5, color = BLACK, x = L, width = CW, gap = 2.5, align = 'left' } = {}) => {
      doc.font(font).fontSize(size).fillColor(color).text(text, x, y, { width, lineGap: gap, align });
      y += measure(text, { font, size, width, gap });
    };
    const label = (num, text) => { ensure(70); doc.font('P7').fontSize(7.5).fillColor(RED).text(`${num} / ${text.toUpperCase()}`, L, y, { lineBreak: false }); y += 14; };
    const title = (text) => { write(text, { font: 'P7', size: 20, gap: 1 }); y += 8; };
    const sub = (text) => { ensure(30); write(text, { font: 'P7', size: 10 }); y += 3; };
    const para = (text, o = {}) => { ensure(measure(text, o) + 4); write(text, o); y += 5; };
    const bullets = (items) => {
      for (const item of items) {
        const h = measure(item, { width: CW - 16 });
        ensure(h + 5);
        doc.circle(L + 4, y + 5.2, 1.5).fill(BLACK);
        write(item, { x: L + 16, width: CW - 16 });
        y += 4;
      }
    };

    /** Tabla: cols [{w, head}], rows de celdas {t, font?, color?, fill?, sub?}. */
    const table = (cols, rows, { headFill = BLACK, size = 8.2 } = {}) => {
      const pad = 6;
      const head = () => {
        doc.rect(L, y, CW, 20).fill(headFill);
        let x = L;
        for (const c of cols) { doc.font('P7').fontSize(6.8).fillColor('#ffffff').text(c.head, x + pad, y + 7, { width: c.w - 2 * pad, lineBreak: false }); x += c.w; }
        y += 20;
      };
      ensure(20 + 34);
      head();
      for (const row of rows) {
        const cells = row.map((c) => (typeof c === 'string' ? { t: c } : c));
        const heights = cells.map((c, i) => measure(c.t, { font: c.font ?? 'P4', size, width: cols[i].w - 2 * pad }) + (c.sub ? measure(c.sub, { size: 6.8, width: cols[i].w - 2 * pad }) + 2 : 0));
        const rh = Math.max(...heights) + 2 * pad;
        if (y + rh > BOTTOM) { newPage(); head(); }
        let x = L;
        cells.forEach((c, i) => {
          if (c.fill) doc.rect(x, y, cols[i].w, rh).fill(c.fill);
          doc.font(c.font ?? 'P4').fontSize(size).fillColor(c.color ?? BLACK).text(c.t, x + pad, y + pad, { width: cols[i].w - 2 * pad, lineGap: 2.5 });
          if (c.sub) doc.font('P4').fontSize(6.8).fillColor(GRAY).text(c.sub, x + pad, y + pad + measure(c.t, { font: c.font ?? 'P4', size, width: cols[i].w - 2 * pad }) + 2, { width: cols[i].w - 2 * pad });
          x += cols[i].w;
        });
        doc.moveTo(L, y + rh).lineTo(W - L, y + rh).lineWidth(0.5).strokeColor(LINE).stroke();
        y += rh;
      }
      y += 6;
    };

    // ── Qué lleva ───────────────────────────────────────────────────────────────────────────────
    const said = lines(proposal.diagnosis_said);
    const analysis = lines(proposal.diagnosis_analysis);
    const on = includedComponents(proposal.components);
    const hasAds = proposal.components?.anuncios !== false;
    const adsLines = lines(proposal.ads_plan);
    const agency = clean(proposal.agency_note).trim();
    const n = sectionNumbers({ diagnostico: said.length + analysis.length > 0, plan: true, pautas: hasAds || adsLines.length > 0, cronograma: true, inversion: true, agencia: !!agency, pasos: true });
    const p = proposalPricing({ promo: Number(proposal.promo_monthly), list: Number(proposal.list_monthly) });
    const validLong = longDate(validUntil);

    // ── Portada ─────────────────────────────────────────────────────────────────────────────────
    newPage();
    doc.font('P7').fontSize(7.5).fillColor(RED).text('PROPUESTA', L, y, { lineBreak: false }); y += 16;
    doc.font('P8').fontSize(38).fillColor(BLACK).text('Plan NEBU', L, y, { lineBreak: false }); y += 44;
    const size = company.length > 22 ? 24 : company.length > 14 ? 30 : 38;
    doc.font('P8').fontSize(size).fillColor(BLACK).text('para ', L, y, { continued: true, width: CW }).fillColor(RED).text(company, { width: CW });
    y = doc.y + 6;
    write('Tu departamento digital completo: construimos, lanzamos, medimos y mejoramos.', { size: 11, color: GRAY });
    y += 14;
    const to = clean(proposal.client_contact).trim() ? `${clean(proposal.client_contact).trim()} · ${company}` : company;
    const info = [
      ['Para', to, 'Fecha', longDate(sentOn)],
      ['Preparó', `${clean(preparedBy)} · NEBU Studio`, 'Vigencia', `Hasta el ${weekdayEs(validUntil)} ${validLong} (${proposal.valid_days} días hábiles)`],
    ];
    doc.moveTo(L, y).lineTo(W - L, y).lineWidth(0.7).strokeColor(BLACK).stroke();
    for (const [l1, v1, l2, v2] of info) {
      const rh = Math.max(measure(v1, { size: 8.5, width: 150, gap: 2 }), measure(v2, { size: 8.5, width: CW - 290, gap: 2 })) + 16;
      doc.font('P4').fontSize(8).fillColor(GRAY).text(l1, L, y + 8, { lineBreak: false });
      doc.font('P4').fontSize(8.5).fillColor(BLACK).text(v1, L + 62, y + 8, { width: 150, lineGap: 2 });
      doc.font('P4').fontSize(8).fillColor(GRAY).text(l2, L + 240, y + 8, { lineBreak: false });
      doc.font('P4').fontSize(8.5).fillColor(BLACK).text(v2, L + 290, y + 8, { width: CW - 290, lineGap: 2 });
      y += rh;
      doc.moveTo(L, y).lineTo(W - L, y).lineWidth(0.5).strokeColor(BLACK).stroke();
    }
    y += 22;

    // ── Diagnóstico ─────────────────────────────────────────────────────────────────────────────
    if (n.diagnostico) {
      label(n.diagnostico, 'Diagnóstico');
      title('Lo que nos platicaste y analizamos');
      if (said.length) { sub('Lo que nos platicaste'); bullets(said); y += 4; }
      if (analysis.length) { sub('Lo que analizamos'); bullets(analysis); }
      y += 12;
    }

    // ── Qué vamos a hacer ───────────────────────────────────────────────────────────────────────
    ensure(160);
    label(n.plan, 'Qué vamos a hacer');
    title(`Un contrato de ${MONTHS} meses de implementación`);
    para('Construimos, lanzamos y medimos. Estas son las piezas del plan y cómo te benefician.', { color: GRAY });
    table([{ w: 105, head: 'QUÉ' }, { w: 255, head: 'QUÉ HACEMOS' }, { w: CW - 360, head: 'CÓMO TE BENEFICIA' }], [
      ...on.map((c) => [{ t: c.es, font: 'P5' }, c.detail, c.benefit]),
      [{ t: 'Reporte y junta mensual', font: 'P5' }, 'Reporte ejecutivo de una página y junta de estrategia cada mes.', 'Ves qué pasa cada mes y qué mejorar.'],
    ]);
    para(HOSTING_NOTE, { size: 7.8, color: GRAY });
    y += 10;

    // ── Pautas ──────────────────────────────────────────────────────────────────────────────────
    if (n.pautas) {
      ensure(110);
      label(n.pautas, 'Plan de pautas');
      title('Tu plan de anuncios');
      bullets([...adsLines, ...(hasAds && !adsLines.some((l) => /no (est[áa] )?incluid/i.test(l)) ? ['La inversión en anuncios no está incluida en la mensualidad: la pagas directo a cada plataforma con tu tarjeta.'] : [])]);
      y += 10;
    }

    // ── Cronograma ──────────────────────────────────────────────────────────────────────────────
    newPage();
    label(n.cronograma, 'Cronograma de implementación');
    title('Semana por semana');
    para('Desde el día uno arranca el diagnóstico y el plan de acción. Cada mes cierra con reporte y junta.', { color: GRAY });
    {
      const labelW = 190; const finW = 28; const cw = (CW - labelW - finW) / 12; const x0 = L + labelW; const rh = 17;
      const colX = (i) => x0 + (i === 12 ? 12 * cw : i * cw);
      for (let m = 0; m < 3; m++) doc.font('P7').fontSize(6.8).fillColor(BLACK).text(`MES ${m + 1}`, colX(m * 4), y, { lineBreak: false });
      doc.font('P7').fontSize(6.8).fillColor(BLACK).text('MES 4', colX(12), y, { lineBreak: false });
      y += 11;
      for (let i = 0; i < 12; i++) doc.font('P4').fontSize(6.3).fillColor(GRAY).text(`S${(i % 4) + 1}`, colX(i) + 3, y, { lineBreak: false });
      doc.font('P4').fontSize(6.3).fillColor(GRAY).text('Fin', colX(12) + 3, y, { lineBreak: false });
      y += 10;
      doc.moveTo(L, y).lineTo(W - L, y).lineWidth(0.7).strokeColor(BLACK).stroke();
      const gantt = ganttRows(proposal.components);
      for (const i of [0, 4, 8, 12]) doc.moveTo(colX(i), y - 20).lineTo(colX(i), y + gantt.length * rh).lineWidth(0.4).strokeColor(LINE).stroke();
      for (const row of gantt) {
        doc.font('P5').fontSize(8).fillColor(BLACK).text(row.label, L, y + 4.5, { width: labelW - 6, lineBreak: false });
        const color = row.kind === 'hito' ? RED : row.kind === 'continuo' ? '#606060' : BLACK;
        const cells = [...row.cells].sort((a, b) => a - b);
        let start = 0;
        for (let k = 0; k < cells.length; k++) {
          if (k === cells.length - 1 || cells[k + 1] !== cells[k] + 1) {
            const first = cells[start]; const last = cells[k];
            const w = (last === 12 ? finW : (last - first + 1) * cw) - 1;
            doc.rect(colX(first) + 0.5, y + 3, last === 12 ? finW - 1 : w, rh - 6).fill(color);
            start = k + 1;
          }
        }
        y += rh;
        doc.moveTo(L, y).lineTo(W - L, y).lineWidth(0.4).strokeColor(LINE).stroke();
      }
      y += 8;
      doc.rect(L, y + 1, 7, 7).fill(RED); doc.font('P4').fontSize(7).fillColor(GRAY).text('Hitos clave', L + 11, y + 1.5, { lineBreak: false });
      doc.rect(L + 70, y + 1, 7, 7).fill(BLACK); doc.font('P4').fontSize(7).fillColor(GRAY).text('Etapa de trabajo', L + 81, y + 1.5, { lineBreak: false });
      y += 14;
      if (proposal.components?.sistema !== false) { write('El sistema se termina entre las semanas 2 y 4 del mes 2, según la complejidad.', { size: 7.5, color: GRAY }); y += 4; }
    }
    y += 10;
    sub('Qué recibes y cuándo');
    table([{ w: 120, head: 'CUÁNDO' }, { w: CW - 120, head: 'QUÉ RECIBES' }], deliverables(proposal.components).map(([when, what]) => [{ t: when, font: 'P5' }, what]));

    // ── Inversión ───────────────────────────────────────────────────────────────────────────────
    ensure(250);
    y += 6;
    label(n.inversion, 'Inversión');
    title('Elige cómo pagar');
    const cols = [{ w: 190, head: 'FORMA DE PAGO' }, { w: 167, head: `SI PAGAS ANTES DEL ${shortDateUpper(validUntil)}` }, { w: CW - 357, head: `DESPUÉS DEL ${shortDateUpper(validUntil)}` }];
    table(cols, [
      ...SCHEME_KEYS.map((k) => [{ t: SCHEME[k].label, sub: SCHEME[k].sub }, { t: payText(k, p.promo[k]), fill: TINT }, payText(k, p.list[k])]),
      ['Lo que te ahorras de contado', { t: `${mxn(p.promo.contado.saves)} + IVA`, color: RED, font: 'P6', fill: TINT }, `${mxn(p.list.contado.saves)} + IVA`],
    ]);
    para(`Pagando dentro de la vigencia ahorras además ${mxn(p.monthlySavings)} + IVA cada mes frente al precio de lista. Si no necesitas factura, no lleva IVA. ${PAYMENT_NOTE}`, { size: 7.8, color: GRAY });
    para('Después de los primeros 3 meses, la mensualidad se define contigo.', { size: 7.8, color: GRAY });
    y += 8;

    // ── Agencia ─────────────────────────────────────────────────────────────────────────────────
    if (n.agencia) {
      ensure(110);
      label(n.agencia, 'Tu agencia actual');
      title('Contenido y plan, dos trabajos distintos');
      para(agency);
      y += 8;
    }

    // ── Siguientes pasos ────────────────────────────────────────────────────────────────────────
    ensure(130);
    label(n.pasos, 'Siguientes pasos');
    title('Para arrancar');
    NEXT_STEPS(validLong).forEach((step, i) => {
      const h = Math.max(measure(step, { width: CW - 30 }), 14) + 12;
      ensure(h);
      doc.font('P8').fontSize(15).fillColor(RED).text(String(i + 1), L, y - 1, { lineBreak: false });
      write(step, { x: L + 30, width: CW - 30, size: 9.5 });
      y += 10;
      doc.moveTo(L, y).lineTo(W - L, y).lineWidth(0.5).strokeColor(LINE).stroke();
      y += 6;
    });
    y += 8;
    ensure(24);
    write(`${clean(preparedBy)} · NEBU Studio · Puebla, México`, { font: 'P7', size: 9.5 });

    doc.end();
  });
}
