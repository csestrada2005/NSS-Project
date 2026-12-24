// ---------------------------------------------------------------------------
// siteMailTemplate — WNN2 (2026-11-30): correos al comprador con plantillas fijas.
// El dueño (o la IA del editor) escribe asunto y cuerpo en TEXTO PLANO con variables de una lista cerrada; Wyrd dibuja el marco
// (franja con logo o nombre del negocio, color del sitio) y un pie fijo que no se puede quitar. Lo usan el servidor (envío) y
// Ajustes (vista previa): una sola función de dibujo. Todo valor se escapa: un nombre con etiquetas llega como texto.
// ---------------------------------------------------------------------------

export const MAIL_EVENTS = ['order_paid', 'form_ack', 'booking_confirmed'];
export const MAIL_VARS = ['nombre', 'negocio', 'pedido', 'total', 'fecha', 'resumen', 'ayuda'];
/** BX4: {{ayuda}} solo se llena si las respuestas llegan a la tienda (hay a dónde responder); si no, queda vacío. */
export const ORDER_HELP = '¿Necesitas cancelar o cambiar algo? Responde este correo.';
export const MAIL_LIMITS = { subject: 120, body: 2000, logo: 300 };
export const DEFAULT_BAND = '#111111';
export const DEFAULT_BG = '#ffffff';
const HEX = /^#[0-9a-f]{6}$/i;

export const MAIL_DEFAULTS = {
  order_paid: { subject: 'Recibimos tu pago · pedido {{pedido}}', body: 'Hola {{nombre}},\n\nGracias por tu compra en {{negocio}}. Tu pago de {{total}} quedó registrado el {{fecha}}.\n\nPedido {{pedido}}:\n{{resumen}}\n\n{{ayuda}}' },
  form_ack: { subject: 'Recibimos tu mensaje', body: 'Hola {{nombre}},\n\nGracias por escribir a {{negocio}}. Recibimos tu mensaje el {{fecha}} y te responderemos pronto.\n\nLo que nos enviaste:\n{{resumen}}' },
  booking_confirmed: { subject: 'Tu cita con {{negocio}} está agendada', body: 'Hola {{nombre}},\n\nTu cita con {{negocio}} quedó agendada para el {{fecha}}.\n\n{{resumen}}' },
};

/** Valores de muestra para la vista previa y la prueba. */
export const SAMPLE_VALUES = { nombre: 'Ana', pedido: 'A1B2C3D4', total: '$60.00 MXN', fecha: '30 de noviembre de 2026, 12:00', resumen: '1 × Producto de ejemplo — $60.00', ayuda: ORDER_HELP };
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
  const bg = i.bg == null || i.bg === '' ? DEFAULT_BG : String(i.bg);
  if (!HEX.test(bg)) return { error: 'color' };
  const logo = typeof i.logo === 'string' ? i.logo.trim() : '';
  if (logo && (!/^https:\/\/[^\s"'<>\\]+$/.test(logo) || logo.length > MAIL_LIMITS.logo)) return { error: 'logo' };
  return { template: { event: i.event, subject, body, band: band.toLowerCase(), bg: bg.toLowerCase(), logo, enabled: i.enabled !== false } };
}

// Una variable vacía (p. ej. pedido sin nombre) no deja «Hola ,»: se quita el espacio antes de la puntuación.
const fill = (text, values) => String(text).replace(/\{\{\s*([a-z]+)\s*\}\}/g, (_, v) => oneLineOr(values[v], v === 'resumen')).replace(/[ \t]+([,.!?;:])/g, '$1');
const oneLineOr = (v, multiline) => (multiline ? String(v ?? '').trim() : oneLine(v));

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((p) => parseInt(hex.slice(p, p + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const FONT = /^[\w\s',-]{1,200}$/;
const FONT_HREF = /^https:\/\/fonts\.googleapis\.com\/css2?\?[^\s"'<>\\]+$/;
const HTTPS = /^https:\/\/[^\s"'<>\\]+$/;

/**
 * Arma el correo (diseño C «Editorial», 2026-12-12: blanco, sin franja, la letra del sitio, enlace en su color).
 * `t` debe venir de validateMailTemplate (o MAIL_DEFAULTS); `t.band` es el color del enlace y `t.bg` el fondo (los textos se aclaran solos sobre un fondo oscuro; un enlace sin contraste cae a blanco o negro).
 * `values` = las variables (texto suelto, sin escapar). `link` opcional { label, url } (solo https): enlace fijo debajo del cuerpo.
 * `look` opcional = lo que se toma del sitio (server/siteLook.js): { logo (PNG https), fonts: { heading, body, href } }.
 * → { subject, html, text }
 */
export function renderSiteMail(t, values = {}, link = null, look = {}) {
  const v = { ...values, negocio: oneLine(values.negocio) || 'tu sitio' };
  const band = HEX.test(t.band ?? '') ? t.band : DEFAULT_BAND;
  const bg = HEX.test(t.bg ?? '') ? t.bg : DEFAULT_BG;
  const dark = lum(bg) < 0.4;
  // Colores que siempre se leen sobre el fondo: oscuro → textos claros; un enlace sin contraste cae a blanco o negro.
  const c = dark ? { head: '#ffffff', text: '#D6D6D3', name: '#ffffff', team: '#BDBDB9', small: '#9A9A96', line: 'rgba(255,255,255,.18)' } : { head: '#111111', text: '#3A3A3A', name: '#111111', team: '#555555', small: '#8A8A86', line: '#E6E6E3' };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const accent = contrast(band, bg) >= 3 ? band : dark ? '#ffffff' : DEFAULT_BAND;
  const subject = oneLine(fill(t.subject, v)).slice(0, 200);
  const body = fill(t.body, v).replace(/\n{3,}/g, '\n\n').trim();
  const footer = mailFooter(v.negocio, t.event);
  const okLink = link && HTTPS.test(String(link.url)) ? link : null;
  const fonts = look?.fonts ?? {};
  const bodyFont = FONT.test(fonts.body ?? '') ? fonts.body : 'Arial, Helvetica, sans-serif';
  const headFont = FONT.test(fonts.heading ?? '') ? fonts.heading : bodyFont;
  const logo = HTTPS.test(look?.logo ?? '') ? look.logo : '';
  const paras = body.split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.7;color:${c.text}">${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${FONT_HREF.test(fonts.href ?? '') ? `<link href="${esc(fonts.href)}" rel="stylesheet">` : ''}</head>
<body style="margin:0;padding:0;background:${bg}" bgcolor="${bg}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${bg}" style="background:${bg}"><tr><td align="center" style="padding:0 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:${bodyFont};color:${c.text}">
<tr><td style="padding:44px 28px 0">${logo ? `<img src="${esc(logo)}" alt="" width="32" height="32" style="display:inline-block;width:32px;height:32px;border:0;border-radius:6px;vertical-align:middle;margin-right:10px">` : ''}<span style="font-size:14px;font-weight:bold;color:${c.name};vertical-align:middle">${esc(v.negocio)}</span></td></tr>
<tr><td style="padding:48px 28px 0">
<h1 style="margin:0 0 24px;font-family:${headFont};font-size:32px;line-height:1.2;font-weight:400;color:${c.head}">${esc(subject)}</h1>
${paras}
${okLink ? `<p style="margin:24px 0 0"><a href="${esc(okLink.url)}" style="color:${accent};font-size:16px;font-weight:bold;text-decoration:none;border-bottom:2px solid ${accent};padding-bottom:2px">${esc(okLink.label)} &rarr;</a></p>` : ''}
</td></tr>
<tr><td style="padding:44px 28px 44px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid ${c.line};padding-top:20px">
<p style="margin:0 0 6px;font-size:13px;color:${c.team}">El equipo de ${esc(v.negocio)}</p>
<p style="margin:0;font-size:12px;line-height:1.5;color:${c.small}">${esc(footer)}</p>
</td></tr></table></td></tr>
</table></td></tr></table></body></html>`;
  const text = `${body}${okLink ? `\n\n${okLink.label}: ${okLink.url}` : ''}\n\n—\n${footer}`;
  return { subject, html, text };
}
