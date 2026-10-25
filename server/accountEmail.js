// ---------------------------------------------------------------------------
// accountEmail — correos de cuenta (confirmar, recuperar contraseña) de un proyecto, por Resend (E1a, 2026-10-25).
// Supabase sin SMTP propio sólo entrega al equipo del proyecto y con tope de 2/hora: no sirve para clientas reales.
//
// Llave POR PROYECTO: se crea una llave de Resend `sending_access` atada al dominio, con nombre `wyrd-<ref>`, y sólo
// se escribe en el SMTP de ESE Supabase. Wyrd NO la guarda (decisión de Samuel): para rotar se busca por nombre, se crea
// la nueva, se escribe y se borran las demás con ese nombre. «Activo» se lee en vivo de la config de Auth.
//
// Condiciones de seguridad (las mismas que authSignup.js): ni el token de gestión, ni la llave completa, ni la del proyecto
// salen en errores ni registros (sólo códigos HTTP / motivos); el que llama verifica ANTES que el usuario es dueño.
// Rotación de RESEND_API_KEY: sólo en Render; al cambiarla no se pueden crear llaves nuevas (las ya escritas siguen sirviendo).
// ---------------------------------------------------------------------------

export const DEFAULT_MAIL_DOMAIN = 'nebustudio.com';
export const ACCOUNT_EMAIL_RATE_LIMIT = 30; // por hora; el plan gratis de Resend aguanta 100 al día
const RESEND = 'https://api.resend.com';

// Sin llaves: el nombre del sitio va dentro de una plantilla de Go y no puede abrir una variable.
const cleanSite = (name) => String(name || '').replace(/[{}]/g, '').trim().slice(0, 60) || 'Tu sitio';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Supabase los cambia solo: los *_custom_contents se prenden al escribir un asunto/plantilla (E0) y custom_oauth_max_providers
// pasa de 3 a 32767 al poner SMTP propio (visto en el check del 2026-10-25).
const CUSTOM = /_custom_contents$|^custom_oauth_max_providers$/;

export const keyName = (ref) => `wyrd-${ref}`;

function html(site, text, button) {
  return `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto"><h2>${esc(site)}</h2><p>${text}</p>`
    + `<p><a href="{{ .ConfirmationURL }}" style="background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${button}</a></p>`
    + `<p style="color:#666;font-size:12px">Si no fuiste tú, ignora este correo.</p></div>`;
}

/** Campos de Auth que se escriben (menos la contraseña del SMTP, que se agrega al escribir). */
export function accountEmailFields({ siteName, domain = DEFAULT_MAIL_DOMAIN }) {
  const site = cleanSite(siteName);
  return {
    smtp_host: 'smtp.resend.com',
    smtp_port: '465',
    smtp_user: 'resend',
    smtp_admin_email: `noreply@${domain}`,
    smtp_sender_name: site.replace(/[\r\n<>"]/g, ''),
    mailer_subjects_confirmation: `Confirma tu correo en ${site}`.replace(/[\r\n]/g, ' '),
    mailer_templates_confirmation_content: html(site, 'Gracias por crear tu cuenta. Confirma tu correo para entrar.', 'Confirmar mi correo'),
    mailer_subjects_recovery: `Recupera tu contraseña de ${site}`.replace(/[\r\n]/g, ' '),
    mailer_templates_recovery_content: html(site, 'Recibimos una solicitud para cambiar tu contraseña.', 'Cambiar mi contraseña'),
  };
}

async function call(fetchImpl, url, init) {
  const r = await fetchImpl(url, init);
  let body = null;
  try { body = await r.json(); } catch { /* sin cuerpo */ }
  return { ok: r.ok, status: r.status, body };
}

/**
 * Crea la llave del proyecto, escribe SMTP + plantillas en su Auth, lee de vuelta, rota las llaves viejas.
 * @returns {Promise<{ active: true, rateLimit: boolean, unexpected: string[] }>} `unexpected` = «campo (antes → después)», secretos como ***; lanza Error(motivo) sin secretos;
 *   si algo falla después de crear la llave, la borra (no quedan llaves sueltas).
 */
export async function setupAccountEmail({ ref, mgmtToken, resendKey, siteName, domain = DEFAULT_MAIL_DOMAIN, fetchImpl = fetch }) {
  const rh = { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' };
  const mh = { Authorization: `Bearer ${mgmtToken}`, 'Content-Type': 'application/json' };
  const cfgUrl = `https://api.supabase.com/v1/projects/${ref}/config/auth`;

  const doms = await call(fetchImpl, `${RESEND}/domains`, { headers: rh });
  if (!doms.ok) throw new Error(`resend domains ${doms.status}`);
  const dom = doms.body?.data?.find?.((d) => d.name === domain);
  if (!dom) throw new Error('domain_missing');
  if (dom.status !== 'verified') throw new Error('domain_not_verified');

  const before = await call(fetchImpl, cfgUrl, { headers: mh });
  if (!before.ok) throw new Error(`GET config/auth ${before.status}`);

  const made = await call(fetchImpl, `${RESEND}/api-keys`, {
    method: 'POST', headers: rh, body: JSON.stringify({ name: keyName(ref), permission: 'sending_access', domain_id: dom.id }),
  });
  if (!made.ok || !made.body?.token || !made.body?.id) throw new Error(`resend create key ${made.status}`);
  const newId = made.body.id;
  const dropNew = () => call(fetchImpl, `${RESEND}/api-keys/${newId}`, { method: 'DELETE', headers: rh }).catch(() => null);

  const fields = accountEmailFields({ siteName, domain });
  let after;
  try {
    const patched = await call(fetchImpl, cfgUrl, { method: 'PATCH', headers: mh, body: JSON.stringify({ ...fields, smtp_pass: made.body.token }) });
    if (!patched.ok) throw new Error(`PATCH config/auth ${patched.status}`);
    after = await call(fetchImpl, cfgUrl, { headers: mh });
    if (!after.ok) throw new Error(`GET config/auth ${after.status}`);
    const wrong = ['smtp_host', 'smtp_user', 'smtp_admin_email', 'mailer_subjects_confirmation', 'mailer_subjects_recovery']
      .filter((k) => after.body?.[k] !== fields[k]);
    if (wrong.length) throw new Error(`not_applied: ${wrong.join(',')}`);
  } catch (e) {
    await dropNew();
    throw e;
  }

  // Campos que cambiaron sin que los escribiéramos (salvo los *_custom_contents): se avisan por nombre.
  const written = new Set([...Object.keys(fields), 'smtp_pass']);
  const SECRET = /pass|secret|key|token|jwt/i;
  const shown = (k, v) => (SECRET.test(k) && v ? '***' : String(JSON.stringify(v)).slice(0, 80));
  const unexpected = [...new Set([...Object.keys(before.body ?? {}), ...Object.keys(after.body ?? {})])]
    .filter((k) => !written.has(k) && !CUSTOM.test(k) && JSON.stringify(before.body?.[k]) !== JSON.stringify(after.body?.[k]))
    .map((k) => `${k} (${shown(k, before.body?.[k])} → ${shown(k, after.body?.[k])})`);

  // Tope de envío en un PATCH aparte: si Supabase no lo deja escribir, los correos igual quedan activos.
  const rl = await call(fetchImpl, cfgUrl, { method: 'PATCH', headers: mh, body: JSON.stringify({ rate_limit_email_sent: ACCOUNT_EMAIL_RATE_LIMIT }) });
  const rateLimit = rl.ok && (await call(fetchImpl, cfgUrl, { headers: mh })).body?.rate_limit_email_sent === ACCOUNT_EMAIL_RATE_LIMIT;

  // Rotación: fuera las demás llaves con este nombre (la nueva ya está escrita y verificada).
  const list = await call(fetchImpl, `${RESEND}/api-keys`, { headers: rh });
  for (const k of list.body?.data ?? []) {
    if (k.name === keyName(ref) && k.id !== newId) await call(fetchImpl, `${RESEND}/api-keys/${k.id}`, { method: 'DELETE', headers: rh }).catch(() => null);
  }
  return { active: true, rateLimit, unexpected };
}

/** ¿Los correos de cuenta salen por Resend? Se lee de la config de Auth (nada se guarda en Wyrd). */
export async function accountEmailStatus({ ref, mgmtToken, fetchImpl = fetch }) {
  const r = await call(fetchImpl, `https://api.supabase.com/v1/projects/${ref}/config/auth`, { headers: { Authorization: `Bearer ${mgmtToken}` } });
  if (!r.ok) throw new Error(`GET config/auth ${r.status}`);
  const c = r.body ?? {};
  return { active: c.smtp_host === 'smtp.resend.com' && c.smtp_user === 'resend', sender: c.smtp_admin_email ?? null };
}

// --- E1b: editar textos, prueba, estado ampliado --------------------------------------------------------------------------

const KINDS = {
  confirmation: { subject: 'mailer_subjects_confirmation', html: 'mailer_templates_confirmation_content' },
  recovery: { subject: 'mailer_subjects_recovery', html: 'mailer_templates_recovery_content' },
};
// Variables propias que ve el dueño → las de Supabase (Go templates). Cualquier otra `{{` se rechaza: una plantilla de Go puede
// leer más datos del usuario de lo que el dueño cree.
const VARS = { enlace: '{{ .ConfirmationURL }}', correo: '{{ .Email }}' };
const toAuth = (text, site, asHtml) => text.replace(/\{\{\s*(enlace|correo|sitio)\s*\}\}/g, (_, v) => (v === 'sitio' ? (asHtml ? esc(site) : site) : VARS[v]));
const toEditable = (text) => String(text ?? '').replaceAll('{{ .ConfirmationURL }}', '{{enlace}}').replaceAll('{{ .Email }}', '{{correo}}');
const leftover = (text) => /\{\{|\}\}/.test(text.replace(/\{\{\s*\.(?:ConfirmationURL|Email)\s*\}\}/g, ''));

/** Valida lo que escribió el dueño y lo pasa a campos de Auth. `{ error }` = motivo corto, sin tocar nada. */
export function parseAccountTemplate({ kind, subject, html, siteName }) {
  const k = KINDS[kind];
  const site = cleanSite(siteName);
  if (!k) return { error: 'kind' };
  if (typeof subject !== 'string' || !subject.trim() || subject.length > 150 || /[\r\n]/.test(subject)) return { error: 'subject' };
  if (typeof html !== 'string' || !html.trim() || html.length > 20000) return { error: 'html' };
  if (/<\s*script/i.test(html)) return { error: 'script' };
  if (!/\{\{\s*enlace\s*\}\}/.test(html)) return { error: 'missing_link' }; // sin el enlace el correo no sirve
  const s = toAuth(subject.trim(), site, false);
  const h = toAuth(html, site, true);
  if (leftover(s) || leftover(h) || /\{\{\s*\.ConfirmationURL/.test(s)) return { error: 'unknown_variable' };
  return { fields: { [k.subject]: s, [k.html]: h } };
}

const cfgOf = async (fetchImpl, ref, mgmtToken) => {
  const r = await call(fetchImpl, `https://api.supabase.com/v1/projects/${ref}/config/auth`, { headers: { Authorization: `Bearer ${mgmtToken}` } });
  if (!r.ok) throw new Error(`GET config/auth ${r.status}`);
  return r.body ?? {};
};

/** Textos actuales (con las variables propias) para la pantalla. */
export async function readAccountTemplates({ ref, mgmtToken, fetchImpl = fetch }) {
  const c = await cfgOf(fetchImpl, ref, mgmtToken);
  return Object.fromEntries(Object.entries(KINDS).map(([kind, k]) => [kind, { subject: toEditable(c[k.subject]), html: toEditable(c[k.html]) }]));
}

/** Escribe UN texto (asunto + plantilla de un tipo) y lo lee de vuelta. Lanza con el motivo, sin secretos. */
export async function writeAccountTemplate({ ref, mgmtToken, kind, subject, html, siteName, fetchImpl = fetch }) {
  const parsed = parseAccountTemplate({ kind, subject, html, siteName });
  if (parsed.error) throw Object.assign(new Error(`invalid_${parsed.error}`), { code: parsed.error });
  const url = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
  const mh = { Authorization: `Bearer ${mgmtToken}`, 'Content-Type': 'application/json' };
  const before = await cfgOf(fetchImpl, ref, mgmtToken);
  const p = await call(fetchImpl, url, { method: 'PATCH', headers: mh, body: JSON.stringify(parsed.fields) });
  if (!p.ok) throw new Error(`PATCH config/auth ${p.status}`);
  const after = await cfgOf(fetchImpl, ref, mgmtToken);
  const wrong = Object.keys(parsed.fields).filter((f) => after[f] !== parsed.fields[f]);
  if (wrong.length) throw new Error(`not_applied: ${wrong.join(',')}`);
  const unexpected = Object.keys({ ...before, ...after })
    .filter((f) => !(f in parsed.fields) && !CUSTOM.test(f) && JSON.stringify(before[f]) !== JSON.stringify(after[f]));
  return { unexpected };
}

/**
 * «Enviarme una prueba»: espera a que Auth muestre el remitente de Resend (tope attempts × intervalMs) y SÓLO entonces manda
 * el correo (por Resend, con el asunto y la plantilla actuales de Auth, el enlace de relleno). Si no coincide, no manda nada.
 * @returns {Promise<{ sent: boolean, reason?: 'not_active' }>}
 */
export async function sendAccountTest({ ref, mgmtToken, resendKey, to, kind = 'confirmation', siteName, domain = DEFAULT_MAIL_DOMAIN, siteUrl = '#',
  attempts = 12, intervalMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), fetchImpl = fetch }) {
  const k = KINDS[kind];
  if (!k) throw new Error('invalid_kind');
  const site = cleanSite(siteName);
  for (let i = 0; i < attempts; i += 1) {
    const c = await cfgOf(fetchImpl, ref, mgmtToken);
    if (c.smtp_host === 'smtp.resend.com' && c.smtp_admin_email === `noreply@${domain}` && c[k.subject] && c[k.html]) {
      const subject = String(c[k.subject]).replaceAll('{{ .Email }}', to);
      const body = String(c[k.html]).replaceAll('{{ .ConfirmationURL }}', siteUrl).replaceAll('{{ .Email }}', esc(to));
      const r = await call(fetchImpl, `${RESEND}/emails`, {
        method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: `${c.smtp_sender_name || site} <noreply@${domain}>`, to: [to], subject: `[Prueba] ${subject}`, html: body }),
      });
      if (!r.ok) throw new Error(`resend send ${r.status}`);
      return { sent: true };
    }
    if (i < attempts - 1) await sleep(intervalMs);
  }
  return { sent: false, reason: 'not_active' };
}

/** Fecha de creación de la llave `wyrd-<ref>` (para Secretos). null si no se pudo ver. Nunca lanza. */
export async function accountKeyCreatedAt({ ref, resendKey, fetchImpl = fetch }) {
  try {
    const r = await call(fetchImpl, `${RESEND}/api-keys`, { headers: { Authorization: `Bearer ${resendKey}` } });
    return r.body?.data?.find?.((k) => k.name === keyName(ref))?.created_at ?? null;
  } catch { return null; }
}
