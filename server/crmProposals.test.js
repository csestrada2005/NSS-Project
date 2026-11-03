import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendProposal, proposalEmail, previewProposalPdf, pdfFileName } from './crmProposals.js';

// Base simulada mínima: from(t).select().eq().maybeSingle() y from(t).update(p).eq(). Registra cada escritura.
function fakeDb(tables) {
  const writes = [];
  return {
    writes,
    from(t) {
      let filter = null; let patch = null;
      const b = {
        select() { return b; },
        update(p) { patch = p; return b; },
        eq(c, v) {
          if (patch) { tables[t].filter((r) => r[c] === v).forEach((r) => Object.assign(r, patch)); writes.push({ t, patch }); return Promise.resolve({ error: null }); }
          filter = [c, v]; return b;
        },
        maybeSingle() { return Promise.resolve({ data: tables[t].find((r) => r[filter[0]] === filter[1]) ?? null }); },
      };
      return b;
    },
  };
}

const NOW = new Date(2026, 9, 21, 10, 0, 0);   // miércoles 21 de octubre de 2026 (el día de la cotización de Oribela)
const world = (o = {}) => {
  const tables = {
    profiles: [{ id: 'v1', role: 'vendedor', full_name: 'Josep', email: 'josep@nebustudio.com' }, { id: 'v2', role: 'vendedor', full_name: 'Otra', email: 'o@nebustudio.com' }, { id: 'adm', role: 'admin', full_name: 'Ana', email: 'a@nebustudio.com' }],
    deals: [{ id: 'd1', user_id: 'v1', title: 'Lead Omar', stage: 'proposal', deadline: null, ...o.deal }],
    crm_proposals: o.noProposal ? [] : [{
      deal_id: 'd1', client_contact: 'Omar', client_company: 'Oribela', client_email: ' Omar@Oribela.com ', promo_monthly: 37000, list_monthly: 45500, valid_days: 5,
      components: { web: true, sistema: true, anuncios: true, mejoras: false, capacitacion: false },
      diagnosis_said: '- Tu página no vende\n- Quieres un solo sistema', diagnosis_analysis: 'La página es el cuello de botella', ads_plan: 'Arrancamos con $500 USD', agency_note: '', ...o.proposal,
    }],
  };
  const db = fakeDb(tables);
  const sent = [];
  const mail = async (m) => { sent.push(m); return o.mailOk !== false; };
  return { tables, db, sent, mail };
};
const FAKE_PDF = Buffer.from('%PDF-1.3 fake');
const send = (w, userId = 'v1', extra = {}) => sendProposal({ db: w.db, mail: w.mail, userId, dealId: 'd1', now: NOW, buildPdf: async () => FAKE_PDF, ...extra });

test('S1 enviar: manda el correo al cliente (responde al vendedor), pasa el deal a Negociación y lo llena solo', async () => {
  const w = world();
  const r = await send(w);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.sent_to, r.body.valid_until], ['omar@oribela.com', '2026-10-28']);
  assert.equal(w.sent.length, 1);
  assert.deepEqual([w.sent[0].to, w.sent[0].replyTo, w.sent[0].subject], ['omar@oribela.com', 'josep@nebustudio.com', 'Plan NEBU para Oribela']);
  assert.deepEqual(w.sent[0].attachments, [{ filename: 'Plan-NEBU-Oribela.pdf', content: FAKE_PDF.toString('base64') }]);
  const deal = w.tables.deals[0];
  assert.deepEqual([deal.stage, deal.probability, deal.title, deal.deadline], ['negotiation', 70, 'Oribela', '2027-01-21']);
  assert.match(deal.scope_description, /Página web, Sistema NEBU con IA, Anuncios\./);
  assert.doesNotMatch(deal.scope_description, /Mejoras|Capacitación/);
  const p = w.tables.crm_proposals[0];
  assert.deepEqual([p.sent_to, p.valid_until], ['omar@oribela.com', '2026-10-28']);
});

test('S2 el correo lleva las cifras de Oribela exactas, sólo las piezas incluidas y escapa el texto del cliente', async () => {
  const w = world({ proposal: { diagnosis_said: '- <script>alert(1)</script> & más', agency_note: 'Hoy pagas $7,899 + IVA' } });
  await send(w);
  const html = w.sent[0].html;
  for (const t of ['3 pagos de $37,000 + IVA', '2 pagos de $55,500 + IVA', '$88,800 + IVA', '$22,200 + IVA', '3 pagos de $45,500 + IVA', '2 pagos de $68,250 + IVA', '$109,200 + IVA', '$27,300 + IVA', '$8,500 + IVA', '28 DE OCTUBRE DE 2026', '21 de octubre de 2026', 'Josep · NEBU Studio']) assert.ok(html.includes(t), t);
  assert.ok(html.includes('Página web') && html.includes('Anuncios'));
  assert.ok(!html.includes('Mejoras tecnológicas') && !html.includes('Capacitación en IA'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('05 / Tu agencia actual') && html.includes('01 / Diagnóstico') && html.includes('04 / Inversión') && html.includes('06 / Siguientes pasos'));
  assert.ok(html.includes('transferencia bancaria o tarjeta') && !/efectivo|garant|devoluci/i.test(html));
  assert.ok(html.includes('Adjuntamos la propuesta en PDF'));
});

test('S3 si el correo falla NO cambia nada: ni la etapa ni la propuesta; se puede reintentar', async () => {
  const w = world({ mailOk: false });
  const r = await send(w);
  assert.equal(r.status, 502);
  assert.equal(w.db.writes.length, 0);
  assert.equal(w.tables.deals[0].stage, 'proposal');
  assert.equal(w.tables.crm_proposals[0].sent_at, undefined);
});

test('S4 permisos: otro vendedor no; el admin sí; sin perfil no', async () => {
  assert.equal((await send(world(), 'v2')).status, 403);
  assert.equal((await send(world(), 'nadie')).status, 403);
  const w = world();
  assert.equal((await send(w, 'adm')).status, 200);
  assert.equal(w.sent[0].replyTo, 'a@nebustudio.com');
});

test('S5 validaciones: correo inválido, sin empresa, sin propuesta guardada, etapa que no es de envío', async () => {
  assert.equal((await send(world({ proposal: { client_email: 'nope' } }))).body.error, 'BAD_EMAIL');
  assert.equal((await send(world({ proposal: { client_company: '  ' } }))).body.error, 'NO_COMPANY');
  assert.equal((await send(world({ noProposal: true }))).body.error, 'NO_PROPOSAL');
  for (const stage of ['closed_won', 'closed_lost']) assert.equal((await send(world({ deal: { stage } }))).body.error, 'BAD_STAGE');
  const w = world({ proposal: { client_email: 'nope' } });
  await send(w);
  assert.equal(w.sent.length, 0);
});

test('S6 reenvío desde Negociación: manda otra vez y NO mueve el deadline que ya tenía', async () => {
  const w = world({ deal: { stage: 'negotiation', deadline: '2027-02-15' } });
  const r = await send(w);
  assert.equal(r.status, 200);
  assert.equal(w.tables.deals[0].deadline, '2027-02-15');
  assert.equal(w.tables.deals[0].stage, 'negotiation');
});

test('S7 proposalEmail: sin diagnóstico ni pautas no deja secciones vacías', () => {
  const { html } = proposalEmail({ proposal: { client_company: 'X', client_contact: '', promo_monthly: 25000, list_monthly: 30000, valid_days: 5, components: {}, diagnosis_said: '', diagnosis_analysis: '', ads_plan: '', agency_note: '' }, preparedBy: 'Josep', sentOn: '2026-11-03', validUntil: '2026-11-10' });
  assert.ok(!html.includes('Diagnóstico') && !html.includes('Tu agencia actual'));
  assert.ok(html.includes('01 / Qué vamos a hacer') && html.includes('02 / Plan de pautas'));   // con anuncios incluidos siempre se avisa que la inversión es aparte
  const noAds = proposalEmail({ proposal: { client_company: 'X', client_contact: '', promo_monthly: 25000, list_monthly: 30000, valid_days: 5, components: { anuncios: false }, diagnosis_said: '', diagnosis_analysis: '', ads_plan: '', agency_note: '' }, preparedBy: 'Josep', sentOn: '2026-11-03', validUntil: '2026-11-10' });
  assert.ok(!noAds.html.includes('Plan de pautas'));
  assert.ok(html.includes('3 pagos de $25,000 + IVA') && html.includes('$60,000 + IVA') && html.includes('$5,000 + IVA'));
});

test('S8 si el PDF no se puede armar NO se manda un correo a medias ni cambia nada', async () => {
  const w = world();
  const r = await send(w, 'v1', { buildPdf: async () => { throw new Error('boom'); } });
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'PDF_FAILED');
  assert.equal(w.sent.length, 0);
  assert.equal(w.db.writes.length, 0);
  assert.equal(w.tables.deals[0].stage, 'proposal');
});

test('S9 pdfFileName: sin acentos ni símbolos, con tope y respaldo', () => {
  assert.equal(pdfFileName('Oribela'), 'Plan-NEBU-Oribela.pdf');
  assert.equal(pdfFileName('Panadería «La Esperanza» & Hijos, S.A.'), 'Plan-NEBU-Panaderia-La-Esperanza-Hijos-S-A.pdf');
  assert.equal(pdfFileName('   '), 'Plan-NEBU-cliente.pdf');
  assert.ok(pdfFileName('x'.repeat(200)).length <= 'Plan-NEBU-.pdf'.length + 40);
});

test('S10 vista previa del PDF: el dueño y el admin sí (incluso con el deal cerrado); otro vendedor no; sin propuesta no; no cambia nada', async () => {
  const w = world({ deal: { stage: 'closed_won' } });
  const seen = [];
  const buildPdf = async (a) => { seen.push(a); return FAKE_PDF; };
  const ok = await previewProposalPdf({ db: w.db, userId: 'v1', dealId: 'd1', now: NOW, buildPdf });
  assert.deepEqual([ok.status, ok.filename, ok.pdf], [200, 'Plan-NEBU-Oribela.pdf', FAKE_PDF]);
  assert.deepEqual([seen[0].sentOn, seen[0].validUntil, seen[0].preparedBy], ['2026-10-21', '2026-10-28', 'Josep']);
  assert.equal((await previewProposalPdf({ db: w.db, userId: 'adm', dealId: 'd1', now: NOW, buildPdf })).status, 200);
  assert.equal((await previewProposalPdf({ db: w.db, userId: 'v2', dealId: 'd1', now: NOW, buildPdf })).status, 403);
  assert.equal((await previewProposalPdf({ db: world({ noProposal: true }).db, userId: 'v1', dealId: 'd1', now: NOW, buildPdf })).body.error, 'NO_PROPOSAL');
  assert.equal(w.db.writes.length, 0);
});
