// ---------------------------------------------------------------------------
// crmProposals — enviar la propuesta del Plan NEBU al cliente (bloque A, 2026-11-03).
//
// Todo sale de la BASE, nunca del navegador: el vendedor guarda la propuesta y luego pide «enviar»; el servidor lee la fila, calcula los
// precios, manda el correo y SÓLO SI SALIÓ pasa el deal a «Negociación». Si el correo falla, nada cambia (se puede reintentar).
// `db` es el cliente de servidor de Supabase y `mail` quien manda el correo (ambos se inyectan: así se prueba sin red).
// ---------------------------------------------------------------------------

import { proposalPricing, SCHEME_KEYS, addBusinessDays, addMonths, scopeText, MONTHS } from '../src/utils/proposalPricing.js';
import { PAYMENT_NOTE, HOSTING_NOTE, NEXT_STEPS, longDate, includedComponents, sectionNumbers } from './proposalContent.js';
import { buildProposalPdf } from './proposalPdf.js';
import { emailBand } from './clientInvite.js';
import { loggerFor } from './errorLog.js';
const logError = loggerFor('crm');

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mxn = (n) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
const bullets = (text) => String(text ?? '').split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

const SCHEME_LABEL = { tres: '3 pagos mensuales', dos: '2 pagos (mitad al cerrar, mitad al mes 3)', contado: 'De contado (20% de descuento)' };
const payText = (key, s) => (key === 'tres' ? `3 pagos de ${mxn(s.each)} + IVA` : key === 'dos' ? `2 pagos de ${mxn(s.each)} + IVA` : `${mxn(s.each)} + IVA`);

/** El correo de la propuesta (HTML con el estilo Nebu, sin PDF todavía: el PDF es el bloque C). */
export function proposalEmail({ proposal, preparedBy, sentOn, validUntil }) {
  const p = proposalPricing({ promo: Number(proposal.promo_monthly), list: Number(proposal.list_monthly) });
  const on = includedComponents(proposal.components);
  const said = bullets(proposal.diagnosis_said);
  const analysis = bullets(proposal.diagnosis_analysis);
  const ads = bullets(proposal.ads_plan);
  const agency = String(proposal.agency_note ?? '').trim();
  const hasAds = proposal.components?.anuncios !== false;
  const n = sectionNumbers({ diagnostico: said.length + analysis.length > 0, plan: true, pautas: hasAds || ads.length > 0, inversion: true, agencia: !!agency, pasos: true });
  const h = (t) => `<p style="margin:22px 0 6px;font-size:11px;font-weight:bold;letter-spacing:1px;color:#e0404f;text-transform:uppercase">${esc(t)}</p>`;
  const ul = (items) => `<ul style="margin:0 0 6px 18px;padding:0;font-size:14px;line-height:1.5">${items.map((i) => `<li style="margin:0 0 4px">${esc(i)}</li>`).join('')}</ul>`;
  const cell = 'padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;text-align:left';
  const rows = SCHEME_KEYS.map((k) => `<tr><td style="${cell}">${esc(SCHEME_LABEL[k])}</td><td style="${cell};background:#f6f6f6">${esc(payText(k, p.promo[k]))}</td><td style="${cell}">${esc(payText(k, p.list[k]))}</td></tr>`).join('');
  const to = proposal.client_contact ? `${esc(proposal.client_contact)} · ${esc(proposal.client_company)}` : esc(proposal.client_company);
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4;font-family:Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="620" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:6px;overflow:hidden">
${emailBand('NEBU <span style="color:#e0404f">·</span> Plan NEBU')}
<tr><td style="padding:28px">
<p style="margin:0;font-size:11px;font-weight:bold;letter-spacing:1px;color:#e0404f">PROPUESTA</p>
<p style="margin:4px 0 4px;font-size:26px;font-weight:bold">Plan NEBU para <span style="color:#e0404f">${esc(proposal.client_company)}</span></p>
<p style="margin:0 0 16px;font-size:14px;color:#666">Tu departamento digital completo: construimos, lanzamos, medimos y mejoramos.</p>
<p style="margin:0;font-size:13px;line-height:1.6"><b>Para</b> ${to}<br><b>Fecha</b> ${esc(longDate(sentOn))}<br><b>Preparó</b> ${esc(preparedBy)} · NEBU Studio<br><b>Vigencia</b> Hasta el ${esc(longDate(validUntil))} (${esc(proposal.valid_days)} días hábiles)</p>
${n.diagnostico ? h(`${n.diagnostico} / Diagnóstico`) : ''}
${said.length ? `<p style="margin:0 0 4px;font-size:14px;font-weight:bold">Lo que nos platicaste</p>${ul(said)}` : ''}
${analysis.length ? `<p style="margin:10px 0 4px;font-size:14px;font-weight:bold">Lo que analizamos</p>${ul(analysis)}` : ''}
${h(`${n.plan} / Qué vamos a hacer`)}
<p style="margin:0 0 8px;font-size:14px">Un contrato de ${MONTHS} meses de implementación. Construimos, lanzamos y medimos.</p>
<table width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #111">${on.map((c) => `<tr><td style="${cell};font-weight:bold;width:150px">${esc(c.es)}</td><td style="${cell}">${esc(c.detail)}</td></tr>`).join('')}<tr><td style="${cell};font-weight:bold">Reporte y junta mensual</td><td style="${cell}">Reporte ejecutivo de una página y junta de estrategia cada mes.</td></tr></table>
<p style="margin:6px 0 0;font-size:12px;color:#777">${esc(HOSTING_NOTE)}</p>
${n.pautas ? `${h(`${n.pautas} / Plan de Ads`)}${ul([...ads, ...(hasAds && !ads.some((l) => /no (est[áa] )?incluid/i.test(l)) ? ['La inversión en anuncios no está incluida en la mensualidad: la pagas directo a cada plataforma.'] : [])])}` : ''}
${h(`${n.inversion} / Inversión`)}
<p style="margin:0 0 8px;font-size:14px">Elige cómo pagar</p>
<table width="100%" cellpadding="0" cellspacing="0"><tr style="background:#0d0d0d;color:#fff"><td style="padding:8px 10px;font-size:12px;font-weight:bold">FORMA DE PAGO</td><td style="padding:8px 10px;font-size:12px;font-weight:bold">SI PAGAS ANTES DEL ${esc(longDate(validUntil).toUpperCase())}</td><td style="padding:8px 10px;font-size:12px;font-weight:bold">DESPUÉS</td></tr>${rows}
<tr><td style="${cell}">Lo que te ahorras de contado</td><td style="${cell};background:#f6f6f6;color:#e0404f;font-weight:bold">${esc(mxn(p.promo.contado.saves))} + IVA</td><td style="${cell}">${esc(mxn(p.list.contado.saves))} + IVA</td></tr></table>
<p style="margin:6px 0 0;font-size:12px;color:#777">Pagando dentro de la vigencia ahorras además ${esc(mxn(p.monthlySavings))} + IVA cada mes frente al precio de lista. Si no necesitas factura, no lleva IVA. ${esc(PAYMENT_NOTE)} Después de los primeros ${MONTHS} meses, la mensualidad se define contigo.</p>
${agency ? `${h(`${n.agencia} / Tu agencia actual`)}<p style="margin:0;font-size:14px;line-height:1.5">${esc(agency).replace(/\n/g, '<br>')}</p>` : ''}
${h(`${n.pasos} / Siguientes pasos`)}
<ol style="margin:0 0 6px 18px;padding:0;font-size:14px;line-height:1.6">${NEXT_STEPS(longDate(validUntil)).map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
<p style="margin:18px 0 0;font-size:14px;font-weight:bold">${esc(preparedBy)} · NEBU Studio · Puebla, México</p>
</td></tr>
<tr><td style="padding:14px 28px;background:#fafafa;font-size:11px;color:#999">Adjuntamos la propuesta en PDF. Responde a este correo para cualquier duda.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: `Plan NEBU para ${proposal.client_company}`, html };
}

const fail = (status, error, message) => ({ status, body: { ok: false, error, message } });

/**
 * Envía la propuesta de un deal. Sólo el vendedor dueño del deal o el admin. El deal debe estar en «Propuesta» (primer envío) o
 * «Negociación» (reenvío). Devuelve { status, body }.
 */
export async function sendProposal({ db, mail, userId, dealId, now = new Date(), buildPdf = buildProposalPdf }) {
  const [{ data: caller }, { data: deal }, { data: proposal }] = await Promise.all([
    db.from('profiles').select('role, full_name, email').eq('id', userId).maybeSingle(),
    db.from('deals').select('id, user_id, title, stage, deadline').eq('id', dealId).maybeSingle(),
    db.from('crm_proposals').select('*').eq('deal_id', dealId).maybeSingle(),
  ]);
  if (!caller) return fail(403, 'FORBIDDEN', 'No tienes permiso.');
  if (!deal) return fail(404, 'NOT_FOUND', 'No se encontró el deal.');
  if (deal.user_id !== userId && caller.role !== 'admin') return fail(403, 'FORBIDDEN', 'Ese deal no es tuyo.');
  if (!['proposal', 'negotiation'].includes(deal.stage)) return fail(409, 'BAD_STAGE', 'Sólo se envía la propuesta de un deal en Propuesta o Negociación.');
  if (!proposal) return fail(409, 'NO_PROPOSAL', 'Primero guarda la propuesta.');
  const to = String(proposal.client_email ?? '').trim().toLowerCase();
  if (!EMAIL.test(to)) return fail(400, 'BAD_EMAIL', 'Escribe un correo válido del cliente.');
  if (!String(proposal.client_company ?? '').trim()) return fail(400, 'NO_COMPANY', 'Falta el nombre de la empresa.');

  const preparedBy = (caller.full_name || caller.email || 'NEBU').trim();
  const validUntil = addBusinessDays(now, proposal.valid_days);
  const sentOn = now.toISOString().slice(0, 10);
  const { subject, html } = proposalEmail({ proposal, preparedBy, sentOn, validUntil });
  // El PDF va ADJUNTO. Si no se puede armar, no se manda un correo a medias: se avisa y se reintenta.
  let pdf;
  try { pdf = await buildPdf({ proposal, preparedBy, sentOn, validUntil }); } catch (err) {
    logError('[proposals] pdf failed:', err?.message);
    return fail(502, 'PDF_FAILED', 'No se pudo armar el PDF. La propuesta sigue guardada; intenta de nuevo.');
  }

  const sent = await mail({ to, subject, html, replyTo: caller.email || null, attachments: [{ filename: pdfFileName(proposal.client_company), content: pdf.toString('base64') }] });
  if (!sent) return fail(502, 'MAIL_FAILED', 'No se pudo enviar el correo. La propuesta sigue guardada; intenta de nuevo.');

  const { error: pErr } = await db.from('crm_proposals').update({ sent_at: now.toISOString(), sent_to: to, valid_until: validUntil }).eq('deal_id', dealId);
  const first = deal.stage === 'proposal';
  const { error: dErr } = await db.from('deals').update({
    stage: 'negotiation', probability: 70,
    title: proposal.client_company.trim(),
    scope_description: scopeText(proposal.components),
    timeline: `Contrato de ${MONTHS} meses de implementación (Plan NEBU)`,
    ...(first ? { deadline: addMonths(now, MONTHS) } : {}),
  }).eq('id', dealId);
  // El correo YA salió: si falla guardar, se dice claro (el cliente lo recibió) y se puede reenviar sin riesgo.
  if (pErr || dErr) return fail(500, 'SAVE_FAILED', 'El correo salió, pero no se pudo actualizar el deal. Vuelve a enviar para reintentar.');
  return { status: 200, body: { ok: true, sent_to: to, sent_at: now.toISOString(), valid_until: validUntil } };
}

/** Nombre del archivo: Plan-NEBU-Oribela.pdf (sin acentos ni símbolos). */
export function pdfFileName(company) {
  const slug = String(company ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `Plan-NEBU-${slug || 'cliente'}.pdf`;
}

/**
 * El PDF tal como saldría si se enviara HOY, para verlo antes de mandarlo. Sólo el vendedor dueño o el admin; cualquier etapa.
 * Devuelve { status, pdf, filename } o { status, body } con el error.
 */
export async function previewProposalPdf({ db, userId, dealId, now = new Date(), buildPdf = buildProposalPdf }) {
  const [{ data: caller }, { data: deal }, { data: proposal }] = await Promise.all([
    db.from('profiles').select('role, full_name, email').eq('id', userId).maybeSingle(),
    db.from('deals').select('id, user_id').eq('id', dealId).maybeSingle(),
    db.from('crm_proposals').select('*').eq('deal_id', dealId).maybeSingle(),
  ]);
  if (!caller) return fail(403, 'FORBIDDEN', 'No tienes permiso.');
  if (!deal) return fail(404, 'NOT_FOUND', 'No se encontró el deal.');
  if (deal.user_id !== userId && caller.role !== 'admin') return fail(403, 'FORBIDDEN', 'Ese deal no es tuyo.');
  if (!proposal) return fail(409, 'NO_PROPOSAL', 'Primero guarda la propuesta.');
  const preparedBy = (caller.full_name || caller.email || 'NEBU').trim();
  try {
    const pdf = await buildPdf({ proposal, preparedBy, sentOn: now.toISOString().slice(0, 10), validUntil: addBusinessDays(now, proposal.valid_days) });
    return { status: 200, pdf, filename: pdfFileName(proposal.client_company) };
  } catch (err) {
    logError('[proposals] pdf preview failed:', err?.message);
    return fail(502, 'PDF_FAILED', 'No se pudo armar el PDF.');
  }
}
