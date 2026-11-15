// ---------------------------------------------------------------------------
// accountEmailDesign — el correo de cuenta (confirmar, recuperar) con el estilo de Nebu y editable por campos (2026-10-25).
// Lo usan el servidor (para escribir la plantilla en Auth) y la pantalla (para la vista previa): una sola función de dibujo.
//
// La configuración (textos, colores, logo, pie) viaja DENTRO de la plantilla, en un comentario HTML al principio: no hay tabla
// ni columna nueva, y lo que se lee de Auth es lo que está en uso. Al leer, sólo se reconoce la configuración si al volver a
// dibujarla sale EXACTAMENTE el HTML guardado: si alguien editó el HTML a mano, el correo pasa a «avanzado» y la vista simple
// no se ofrece (nunca muestra campos que ya no corresponden).
// La configuración va en base64 dentro del comentario: sin `{{` (una plantilla de Go lo evalúa incluso en un comentario) ni `--`.
// ---------------------------------------------------------------------------

export const NEBU_THEME = Object.freeze({ band: '#0d0d0d', accent: '#e0404f', footer: 'Enviado con Nebu Studio', logo: '' });
export const DESIGN_DEFAULTS = Object.freeze({
  confirmation: { message: 'Gracias por crear tu cuenta. Confirma tu correo para entrar.', button: 'Confirmar mi correo' },
  recovery: { message: 'Recibimos una solicitud para cambiar tu contraseña.', button: 'Cambiar mi contraseña' },
});
const NOTE = 'Si no fuiste tú, ignora este correo.';
const MARK = 'wyrd-design:';
const HEX = /^#[0-9a-f]{6}$/i;
const LIMITS = { title: 80, message: 400, button: 40, note: 120, footer: 120, logo: 300 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Configuración inicial de un tipo de correo. `logoBase`: dirección pública de Wyrd (APP_URL) o '' si no hay. */
export function defaultDesign(kind, siteName, logoBase = '') {
  const d = DESIGN_DEFAULTS[kind] ?? DESIGN_DEFAULTS.confirmation;
  const base = String(logoBase || '').replace(/\/+$/, '');
  const logo = /^https:\/\//.test(base) ? `${base}/logo.png` : '';
  return { v: 1, title: String(siteName || '').replace(/[{}]/g, '').trim().slice(0, LIMITS.title) || 'Tu sitio', message: d.message, button: d.button, note: NOTE, ...NEBU_THEME, logo };
}

/**
 * Valida lo que escribió el desarrollador. `{ error }` = motivo corto (nada se escribe); `{ design }` = configuración limpia.
 * En los textos sólo vale la variable {{correo}}; cualquier otra llave se rechaza (una plantilla de Go puede leer más de lo que se cree).
 */
export function normalizeDesign(input) {
  const i = input ?? {};
  const text = (k, { multiline = false, optional = false } = {}) => {
    const v = typeof i[k] === 'string' ? i[k].trim() : '';
    if (!v && !optional) return { error: k };
    if (v.length > LIMITS[k] || (!multiline && /[\r\n]/.test(v))) return { error: k };
    if (/\{\{|\}\}/.test(v.replace(/\{\{\s*correo\s*\}\}/g, ''))) return { error: 'unknown_variable' };
    return { v: v.replace(/\{\{\s*correo\s*\}\}/g, '{{correo}}') };
  };
  const out = { v: 1 };
  for (const [k, opts] of [['title', {}], ['message', { multiline: true }], ['button', {}], ['note', { optional: true }], ['footer', { optional: true }]]) {
    const r = text(k, opts);
    if (r.error) return { error: r.error };
    out[k] = r.v;
  }
  for (const k of ['band', 'accent']) {
    if (typeof i[k] !== 'string' || !HEX.test(i[k])) return { error: 'color' };
    out[k] = i[k].toLowerCase();
  }
  const logo = typeof i.logo === 'string' ? i.logo.trim() : '';
  if (logo && (!/^https:\/\/[^\s"'<>\\]+$/.test(logo) || logo.length > LIMITS.logo)) return { error: 'logo' };
  out.logo = logo;
  return { design: out };
}

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((p) => parseInt(hex.slice(p, p + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const onColor = (hex) => (lum(hex) > 0.4 ? '#111111' : '#ffffff');
const toAuth = (t) => esc(t).replace(/\{\{correo\}\}/g, '{{ .Email }}');
// Orden fijo de campos: dibujar dos veces la misma configuración da el mismo HTML (parseDesign lo compara).
const canon = (d) => ({ v: 1, title: d.title, message: d.message, button: d.button, note: d.note, footer: d.footer, band: d.band, accent: d.accent, logo: d.logo });
const marker = (d) => `<!--${MARK}${btoa(unescape(encodeURIComponent(JSON.stringify(canon(d)))))}-->`;

/** Dibuja el correo (HTML para la plantilla de Auth: el enlace va como {{ .ConfirmationURL }}). `d` debe venir de normalizeDesign/defaultDesign. */
export function renderDesign(d) {
  const header = d.logo
    ? `<img src="${esc(d.logo)}" alt="" height="40" style="display:inline-block;height:40px;border:0;vertical-align:middle">`
    : `<span style="font-size:18px;font-weight:bold;color:${onColor(d.band)}">Nebu Studio</span>`;
  return `${marker(d)}
<div style="background:#f4f4f4;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:6px;overflow:hidden;font-family:Arial,sans-serif;color:#111111">
<tr><td bgcolor="${d.band}" style="background:${d.band};padding:16px 28px">${header}</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#111111">${toAuth(d.title)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:#111111">${toAuth(d.message)}</p>
<p style="margin:0 0 24px"><a href="{{ .ConfirmationURL }}" style="display:inline-block;background:${d.accent};color:${onColor(d.accent)};padding:12px 22px;border-radius:4px;text-decoration:none;font-weight:bold;font-size:15px">${toAuth(d.button)}</a></p>
${d.note ? `<p style="margin:0;font-size:12px;line-height:1.5;color:#777777">${toAuth(d.note)}</p>` : ''}
</td></tr>
${d.footer ? `<tr><td style="padding:14px 28px;background:#fafafa;font-size:11px;color:#999999">${toAuth(d.footer)}</td></tr>` : ''}
</table>
</div>`;
}

/** La configuración guardada en una plantilla, o null si no es (o ya no es) un correo de diseño simple. */
export function parseDesign(html) {
  const m = new RegExp(`^<!--${MARK}(.*?)-->`).exec(String(html ?? ''));
  if (!m) return null;
  let raw;
  try { raw = JSON.parse(decodeURIComponent(escape(atob(m[1])))); } catch { return null; }
  const r = normalizeDesign(raw);
  return r.design && renderDesign(r.design) === html ? r.design : null;
}

/** Vista previa: el enlace y el correo de relleno. */
export const previewHtml = (html) => String(html).replaceAll('{{ .ConfirmationURL }}', '#').replaceAll('{{ .Email }}', 'tu@correo.com');
