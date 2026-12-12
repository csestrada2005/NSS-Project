// nebuMail — marco «papel y tinta» de los correos de Nebu (diseño A, 2026-12-12): fondo hueso, búho en tinta + NEBU,
// tarjeta blanca con borde negro de 2px, rojo de marca solo en la etiqueta y el botón. Lo usan el aviso de formulario al dueño,
// la invitación del cliente, las juntas, la propuesta y las alertas diarias.

export const INK = '#141313';
export const RED = '#D62828';
const BLACK = "'Arial Black',Arial,Helvetica,sans-serif";
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Búho en tinta servido por la propia app (Gmail solo muestra imágenes con dirección pública). */
export const nebuLogoUrl = () => `${(process.env.APP_URL || 'https://nebustudio.app').replace(/\/+$/, '')}/email-owl.png`;

export const nebuEyebrow = (text) => `<p style="margin:0 0 10px;font-size:12px;font-weight:bold;letter-spacing:.14em;text-transform:uppercase;color:${RED}">${esc(text)}</p>`;
/** `title` ya escapado (puede llevar <span>). */
export const nebuTitle = (html) => `<p style="margin:0 0 8px;font-family:${BLACK};font-size:24px;line-height:1.25;color:${INK}">${html}</p>`;
export const nebuText = (html, extra = '') => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#2A2828;${extra}">${html}</p>`;
export const nebuButton = (label, url) =>
  /^https:\/\//.test(String(url ?? ''))
    ? `<p style="margin:24px 0 0"><a href="${esc(url)}" style="display:inline-block;background:${RED};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border:2px solid ${INK};border-radius:6px">${esc(label)}</a></p>`
    : '';

/** Correo completo. `inner` = HTML ya escapado de la tarjeta. `note` = línea gris bajo la tarjeta (opcional, ya escapada). */
export function nebuShell(inner, { width = 560, logo = nebuLogoUrl(), note = '' } = {}) {
  const owl = /^https:\/\/[^\s"'<>\\]+$/.test(logo)
    ? `<img src="${esc(logo)}" alt="" width="32" height="30" style="display:inline-block;width:32px;height:30px;border:0;vertical-align:middle;margin-right:10px">`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F2EF">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F2EF"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${width}px;font-family:Arial,Helvetica,sans-serif;color:${INK}">
<tr><td style="padding:0 0 18px">${owl}<span style="font-family:${BLACK};font-size:18px;letter-spacing:.04em;color:${INK};vertical-align:middle">NEBU</span></td></tr>
<tr><td style="background:#ffffff;border:2px solid ${INK};border-radius:6px;padding:30px 32px">
${inner}
</td></tr>
${note ? `<tr><td style="padding:14px 4px 0;font-size:12px;line-height:1.5;color:#6B6B6B">${note}</td></tr>` : ''}
<tr><td style="padding:16px 4px 0;font-size:12px;color:#8A8580">Hecho con Nebu Studio</td></tr>
</table></td></tr></table></body></html>`;
}
