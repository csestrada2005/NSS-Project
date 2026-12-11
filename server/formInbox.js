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

/** Hasta 2 correos extra (además del destino): limpios, sin repetidos ni el destino. null = alguno no es un correo. */
export const MAX_CC = 2;
export function cleanCc(list, primary = '') {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const e = typeof raw === 'string' ? raw.trim() : '';
    if (!e) continue;
    if (!isEmail(e)) return null;
    if (e.toLowerCase() !== String(primary).toLowerCase() && !out.some((x) => x.toLowerCase() === e.toLowerCase())) out.push(e);
  }
  return out.length > MAX_CC ? null : out;
}

/**
 * Correo para el dueño (CM2: estilo Nebu, franja negra y logo de Nebu): una fila por campo. Todo el texto del visitante va escapado.
 * `logo` = dirección https del logo de Nebu (o '' → el nombre en texto).
 */
export function buildMail({ siteName, fields, logo = '' }) {
  const site = cleanName(siteName);
  const head = /^https:\/\/[^\s"'<>\\]+$/.test(logo)
    ? `<img src="${esc(logo)}" alt="Nebu Studio" height="40" style="display:inline-block;height:40px;border:0;vertical-align:middle">`
    : '<span style="font-size:18px;font-weight:bold;color:#ffffff">Nebu Studio</span>';
  const rows = fields
    .map((f) => `<tr><td style="padding:12px 0;border-bottom:1px solid #eeeeee"><div style="font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#777777;margin-bottom:4px">${esc(f.label)}</div><div style="font-size:15px;line-height:1.5;color:#111111;white-space:pre-wrap">${esc(f.value)}</div></td></tr>`)
    .join('');
  return {
    subject: `Nuevo mensaje desde ${site}`,
    html: `<div style="background:#f4f4f4;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:6px;overflow:hidden;font-family:Arial,sans-serif;color:#111111">
<tr><td bgcolor="#0d0d0d" style="background:#0d0d0d;padding:16px 28px">${head}</td></tr>
<tr><td style="padding:28px">
<p style="margin:0 0 4px;font-size:20px;font-weight:bold">Nuevo mensaje</p>
<p style="margin:0 0 16px;font-size:14px;color:#555555">Alguien llenó el formulario de <b>${esc(site)}</b>.</p>
<div style="height:3px;width:40px;background:#e0404f;margin:0 0 8px"></div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
<p style="margin:20px 0 0;font-size:13px;color:#777777">Si respondes a este correo, tu respuesta va directo a quien escribió.</p>
</td></tr>
<tr><td style="padding:14px 28px;background:#fafafa;font-size:11px;color:#999999">Enviado con Nebu Studio</td></tr>
</table>
</div>`,
    text: `Nuevo mensaje desde ${site}\n\n${fields.map((f) => `${f.label}: ${f.value}`).join('\n')}\n\n—\nEnviado con Nebu Studio`,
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
/** `to` = un correo o una lista (destino + extras). */
export async function sendFormMail({ resendKey, to, siteName, fields, replyTo, logo = '', fetchImpl = fetch }) {
  const mail = buildMail({ siteName, fields, logo });
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: fromHeader(siteName), to: [].concat(to), subject: mail.subject, html: mail.html, text: mail.text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  }).catch(() => null);
  return !!res?.ok;
}
