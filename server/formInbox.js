// formInbox — buzón de formularios de los sitios (Bloque 3, destino B «correo»). El sitio (en Vercel) manda el envío a
// Wyrd y Wyrd lo reenvía por Resend al correo del dueño. Sin base de datos para los envíos. El remitente es siempre
// `contacto@<dominio de Wyrd>` con el nombre del negocio al frente; «Responder» va al visitante (reply_to).

export const FORM_MAIL_DOMAIN = 'nebustudio.com';
export const FORM_LIMITS = { perSiteHour: 20, perIpHour: 5, maxFields: 12, maxValue: 2000, maxKey: 60 };
/** Campo trampa: los bots lo llenan, las personas no lo ven. */
export const TRAP_FIELD = 'website';

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
export const isEmail = (s) => typeof s === 'string' && s.length <= 254 && EMAIL.test(s);

/**
 * A quién le llega el formulario: el destino guardado; si no hay y el sitio tiene un Google conectado, el correo de ESA cuenta.
 * Siempre sale de la base (nunca del visitante). Aunque el Gmail no acepte el envío, el respaldo (correo de Wyrd) usa el mismo destinatario.
 */
export function formRecipient(destEmail, google) {
  if (isEmail(destEmail)) return destEmail;
  return google?.ok && isEmail(google.ownerEmail) ? google.ownerEmail : null;
}
const KEY_EMAIL =/(email|correo|mail)/i;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const oneLine = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();

/** Nombre del negocio apto para encabezados: una línea, sin comillas ni ángulos. */
export const cleanName = (name) => oneLine(name).replace(/["<>]/g, '').slice(0, 60) || 'tu sitio';

export function fromHeader(siteName) {
  return `"Formulario de ${cleanName(siteName)}" <contacto@${FORM_MAIL_DOMAIN}>`;
}

/** @returns {{ ok: true, trap: boolean, replyTo: string | null, fields: { label: string, value: string }[] } | { ok: false, error: string }} */
export function parseSubmission(body) {
  const raw = body?.fields;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'fields is required' };
  if (typeof body[TRAP_FIELD] === 'string' && body[TRAP_FIELD].trim()) return { ok: true, trap: true, replyTo: null, fields: [] };
  const entries = Object.entries(raw);
  if (entries.length === 0 || entries.length > FORM_LIMITS.maxFields) return { ok: false, error: 'invalid number of fields' };
  const fields = [];
  for (const [key, value] of entries) {
    if (typeof value !== 'string' && typeof value !== 'number') return { ok: false, error: 'invalid field value' };
    const text = String(value).trim();
    if (text.length > FORM_LIMITS.maxValue) return { ok: false, error: 'field too long' };
    if (text) fields.push({ label: oneLine(key).slice(0, FORM_LIMITS.maxKey) || 'campo', value: text });
  }
  if (fields.length === 0) return { ok: false, error: 'the form is empty' };
  const replyTo = fields.find((f) => KEY_EMAIL.test(f.label) && EMAIL.test(f.value))?.value ?? null;
  return { ok: true, trap: false, replyTo, fields };
}

/** Correo para el dueño: una fila por campo. Todo el texto del visitante va escapado. */
export function buildMail({ siteName, fields }) {
  const site = cleanName(siteName);
  const rows = fields
    .map((f) => `<tr><td style="padding:6px 12px 6px 0;color:#666;vertical-align:top;white-space:nowrap">${esc(f.label)}</td><td style="padding:6px 0;white-space:pre-wrap">${esc(f.value)}</td></tr>`)
    .join('');
  return {
    subject: `Nuevo mensaje desde ${site}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111"><p>Alguien llenó el formulario de <b>${esc(site)}</b>:</p><table>${rows}</table><p style="color:#666;font-size:13px">Si respondes a este correo, tu respuesta va directo a quien escribió.</p></div>`,
    text: `Nuevo mensaje desde ${site}\n\n${fields.map((f) => `${f.label}: ${f.value}`).join('\n')}`,
  };
}

/** Tope por ventana de una hora, en memoria (shortcut: se reinicia al reiniciar Wyrd; subir a tabla si un ataque lo aprovecha). */
export function createLimiter(max, windowMs = 3600_000, now = Date.now) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(t);
    hits.set(key, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(k);
    return true;
  };
}

/** @returns {Promise<boolean>} true sólo si Resend aceptó el correo. */
export async function sendFormMail({ resendKey, to, siteName, fields, replyTo, fetchImpl = fetch }) {
  const mail = buildMail({ siteName, fields });
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: fromHeader(siteName), to: [to], subject: mail.subject, html: mail.html, text: mail.text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  }).catch(() => null);
  return !!res?.ok;
}
