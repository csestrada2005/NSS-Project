// Solicitar junta (Conectores, bloque 2). Reglas puras: validar la petición y decidir si una junta se puede confirmar.
// server.js lee/escribe, habla con Google y manda los avisos.
import { emailBand } from './clientInvite.js';

export const DURATIONS = [15, 30, 45, 60];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** @returns {{ok:true, topic:string, proposedAt:string, durationMin:number}|{ok:false,error:string}} */
export function validateMeetingRequest(body, now = Date.now()) {
  const topic = typeof body?.topic === 'string' ? body.topic.trim() : '';
  if (topic.length < 3 || topic.length > 200) return { ok: false, error: 'Escribe de qué trata la junta (3 a 200 letras).' };
  const t = typeof body?.proposedAt === 'string' ? new Date(body.proposedAt) : null;
  if (!t || Number.isNaN(t.getTime())) return { ok: false, error: 'Elige fecha y hora.' };
  if (t.getTime() < now + 30 * 60000) return { ok: false, error: 'Elige una hora futura (al menos en 30 minutos).' };
  if (t.getTime() > now + 365 * 86400000) return { ok: false, error: 'La fecha está demasiado lejos.' };
  const durationMin = body?.durationMin === undefined ? 30 : body.durationMin;
  if (!DURATIONS.includes(durationMin)) return { ok: false, error: 'Duración no válida.' };
  return { ok: true, topic, proposedAt: t.toISOString(), durationMin };
}

/** ¿Se puede confirmar esta junta? Una junta confirmada, cancelada o ya en proceso no se vuelve a confirmar (nada de dos eventos). */
export function planConfirm(meeting) {
  if (!meeting) return { ok: false, status: 404, error: 'Junta no encontrada' };
  if (meeting.status !== 'pending') return { ok: false, status: 409, error: 'Esa junta ya no está pendiente' };
  return { ok: true };
}

const WHEN = (iso) => new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'full', timeStyle: 'short' });

/** Correo de confirmación (sale de la cuenta de Gmail de quien confirmó). */
export function confirmationEmail({ name, topic, proposedAt, durationMin, meetUrl, confirmerName }) {
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4;font-family:Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:6px;overflow:hidden">
${emailBand('Nebu Studio')}
<tr><td style="padding:28px">
<p style="margin:0 0 12px;font-size:16px">${name ? `Hola ${esc(name)},` : 'Hola,'}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Tu junta <b>${esc(topic)}</b> quedó confirmada${confirmerName ? ` por ${esc(confirmerName)}` : ''}.</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5">${esc(WHEN(proposedAt))} (hora del centro de México) · ${durationMin} min</p>
<p style="margin:0 0 24px"><a href="${esc(meetUrl)}" style="background:#e0404f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:4px;font-weight:bold;display:inline-block">Entrar a la videollamada</a></p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: `Junta confirmada: ${topic}`, html };
}
