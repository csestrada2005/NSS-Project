// ---------------------------------------------------------------------------
// siteMailTemplate — WNN2 (2026-11-30): correos al comprador con plantillas fijas.
// El dueño (o la IA del editor) escribe asunto y cuerpo en TEXTO PLANO con variables de una lista cerrada; Wyrd dibuja el marco
// (franja con logo o nombre del negocio, color del sitio) y un pie fijo que no se puede quitar. Lo usan el servidor (envío) y
// Ajustes (vista previa): una sola función de dibujo. Todo valor se escapa: un nombre con etiquetas llega como texto.
// ---------------------------------------------------------------------------

export const MAIL_EVENTS = ['order_paid', 'form_ack', 'booking_confirmed'];
export const MAIL_VARS = ['nombre', 'negocio', 'pedido', 'total', 'fecha', 'resumen'];
export const MAIL_LIMITS = { subject: 120, body: 2000, logo: 300 };
export const DEFAULT_BAND = '#111111';
const HEX = /^#[0-9a-f]{6}$/i;

export const MAIL_DEFAULTS = {
  order_paid: { subject: 'Recibimos tu pago · pedido {{pedido}}', body: 'Hola {{nombre}},\n\nGracias por tu compra en {{negocio}}. Tu pago de {{total}} quedó registrado el {{fecha}}.\n\nPedido {{pedido}}:\n{{resumen}}' },
  form_ack: { subject: 'Recibimos tu mensaje', body: 'Hola {{nombre}},\n\nGracias por escribir a {{negocio}}. Recibimos tu mensaje el {{fecha}} y te responderemos pronto.\n\nLo que nos enviaste:\n{{resumen}}' },
  booking_confirmed: { subject: 'Tu cita con {{negocio}} está agendada', body: 'Hola {{nombre}},\n\nTu cita con {{negocio}} quedó agendada para el {{fecha}}.\n\n{{resumen}}' },
};

/** Valores de muestra para la vista previa y la prueba. */
export const SAMPLE_VALUES = { nombre: 'Ana', pedido: 'A1B2C3D4', total: '$60.00 MXN', fecha: '30 de noviembre de 2026, 12:00', resumen: '1 × Producto de ejemplo — $60.00' };
/** Muestra de cada correo: el acuse y la cita no hablan de un pedido. */
export const sampleFor = (event) => ({
  ...SAMPLE_VALUES,
  ...(event === 'form_ack' ? { resumen: 'Mensaje: Hola, quiero más información.\nCorreo: ana@ejemplo.com' } : event === 'booking_confirmed' ? { resumen: 'Duración: 30 minutos' } : {}),
});
/** «Sin franja»: la cabecera va en blanco (la columna exige un color, así que no hace falta migración). */
export const NO_BAND = '#ffffff';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const oneLine = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();

const FOOTER_WHY = { order_paid: 'por tu pedido en', form_ack: 'porque nos escribiste en', booking_confirmed: 'por tu cita en' };
export const mailFooter = (negocio, event) => `Recibiste este correo ${FOOTER_WHY[event] ?? 'por tu pedido o mensaje en'} ${oneLine(negocio) || 'este sitio'}.`;

/** Variables que no están en la lista (o llaves sueltas). [] = todo bien. */
export function unknownVars(text) {
  const bad = [];
  const rest = String(text).replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_, v) => { if (!MAIL_VARS.includes(v)) bad.push(v || '(vacía)'); return ''; });
  if (/\{\{|\}\}/.test(rest)) bad.push('{{ sin cerrar');
  return bad;
}

/** Valida lo que escribió el dueño o la IA. → { error, detail? } | { template } (nada se guarda con error). */
export function validateMailTemplate(input) {
  const i = input && typeof input === 'object' ? input : {};
  if (!MAIL_EVENTS.includes(i.event)) return { error: 'event' };
  const subject = typeof i.subject === 'string' ? i.subject.trim() : '';
  const body = typeof i.body === 'string' ? i.body.replace(/\r\n/g, '\n').trim() : '';
  if (!subject || subject.length > MAIL_LIMITS.subject || /[\r\n]/.test(subject)) return { error: 'subject' };
  if (!body || body.length > MAIL_LIMITS.body) return { error: 'body' };
  const bad = [...unknownVars(subject), ...unknownVars(body)];
  if (bad.length) return { error: 'unknown_variable', detail: [...new Set(bad)].join(', ') };
  const band = i.band == null || i.band === '' ? DEFAULT_BAND : String(i.band);
  if (!HEX.test(band)) return { error: 'color' };
  const logo = typeof i.logo === 'string' ? i.logo.trim() : '';
  if (logo && (!/^https:\/\/[^\s"'<>\\]+$/.test(logo) || logo.length > MAIL_LIMITS.logo)) return { error: 'logo' };
  return { template: { event: i.event, subject, body, band: band.toLowerCase(), logo, enabled: i.enabled !== false } };
}

// Una variable vacía (p. ej. pedido sin nombre) no deja «Hola ,»: se quita el espacio antes de la puntuación.
const fill = (text, values) => String(text).replace(/\{\{\s*([a-z]+)\s*\}\}/g, (_, v) => oneLineOr(values[v], v === 'resumen')).replace(/[ \t]+([,.!?;:])/g, '$1');
const oneLineOr = (v, multiline) => (multiline ? String(v ?? '').trim() : oneLine(v));

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((p) => parseInt(hex.slice(p, p + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const onColor = (hex) => (lum(hex) > 0.4 ? '#111111' : '#ffffff');

/**
 * Arma el correo. `t` debe venir de validateMailTemplate (o MAIL_DEFAULTS). `values` = las variables (texto suelto, sin escapar).
 * `link` opcional { label, url } (solo https): botón fijo debajo del cuerpo (p. ej. la llamada de Meet de una cita).
 * → { subject, html, text }
 */
export function renderSiteMail(t, values = {}, link = null) {
  const v = { ...values, negocio: oneLine(values.negocio) || 'tu sitio' };
  const band = HEX.test(t.band ?? '') ? t.band : DEFAULT_BAND;
  const subject = oneLine(fill(t.subject, v)).slice(0, 200);
  const body = fill(t.body, v).replace(/\n{3,}/g, '\n\n').trim();
  const footer = mailFooter(v.negocio, t.event);
  const btnBg = band === NO_BAND ? DEFAULT_BAND : band;
  const okLink = link && /^https:\/\/[^\s"'<>\\]+$/.test(String(link.url)) ? link : null;
  const paras = body.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#111111">${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');
  const header = t.logo
    ? `<img src="${esc(t.logo)}" alt="${esc(v.negocio)}" height="40" style="display:inline-block;height:40px;border:0;vertical-align:middle">`
    : `<span style="font-size:18px;font-weight:bold;color:${onColor(band)}">${esc(v.negocio)}</span>`;
  const html = `<div style="background:#f4f4f4;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:6px;overflow:hidden;font-family:Arial,sans-serif;color:#111111">
<tr><td bgcolor="${band}" style="background:${band};padding:16px 28px${band === NO_BAND ? ';border-bottom:1px solid #eeeeee' : ''}">${header}</td></tr>
<tr><td style="padding:28px">
${paras}
${okLink ? `<p style="margin:10px 0 0"><a href="${esc(okLink.url)}" style="display:inline-block;background:${btnBg};color:${onColor(btnBg)};padding:12px 22px;border-radius:4px;text-decoration:none;font-weight:bold;font-size:15px">${esc(okLink.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:14px 28px;background:#fafafa;font-size:11px;color:#777777">${esc(footer)}</td></tr>
</table>
</div>`;
  const text = `${body}${okLink ? `\n\n${okLink.label}: ${okLink.url}` : ''}\n\n—\n${footer}`;
  return { subject, html, text };
}
