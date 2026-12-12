// ---------------------------------------------------------------------------
// siteMail — WNN2 (2026-11-30): correos al comprador de un sitio importado con plantillas fijas (server/…/siteMailTemplate.js).
// Eventos fijos, sin texto libre ni destinatario que venga del sitio: order_paid (la función de cobro avisa y Wyrd relee el
// pedido), form_ack (acuse, solo si el dueño lo enciende) y booking_confirmed (la cita; sin plantilla queda el texto de antes).
// Remitente (decisión de Samuel): el Gmail del dueño si Google está conectado y acepta; si no, «<negocio>» <noreply@nebustudio.com>.
// Topes: por destinatario y evento por hora (pedido 5, acuse 1, cita 2 = el tope que ya tenía la cita) y 200 por sitio al día.
// Al llegar al tope se registra (sin el correo de la persona) y no se manda.
// shortcut: topes en memoria, se reinician al reiniciar Wyrd; subir a tabla si alguien lo aprovecha.
// ---------------------------------------------------------------------------
import { createLimiter, FORM_MAIL_DOMAIN, isEmail } from './formInbox.js';
import { MAIL_DEFAULTS, renderSiteMail, validateMailTemplate } from '../src/utils/siteMailTemplate.js';

export const SITE_MAIL_CAPS = { perRecipientHour: { order_paid: 5, form_ack: 1, booking_confirmed: 2 }, perSiteDay: 200 };
const TABLE = 'forge_site_mail_templates';
// `*`: la columna `bg` (CORREOS-BG) puede no existir aún si la migración 20240178 no se ha aplicado.
const COLS = '*';
const noBg = (e) => /bg/.test(String(e?.message ?? ''));

/** `<negocio>` <noreply@…>: una línea, sin comillas ni ángulos. */
export const noreplyFrom = (siteName) => `"${String(siteName ?? '').replace(/[\r\n\t"<>]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60) || 'Tu sitio'}" <noreply@${FORM_MAIL_DOMAIN}>`;

/** Fecha legible en México (las tiendas de hoy son de México; shortcut: si hay sitios de otro país, guardar su zona). */
export const mxDate = (d) => new Date(d).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'long', timeStyle: 'short' });
export const money = (n, cur = 'MXN') => `$${Number(n).toFixed(2)} ${cur}`;

/** Resumen y total de un pedido de wyrd_pedidos (items = [{ name, qty, cents }]). */
export function orderValues(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const resumen = items.slice(0, 30).map((l) => `${Number(l.qty) || 1} × ${String(l.name ?? 'Producto').slice(0, 120)} — ${money((Number(l.cents) || 0) / 100, '').trim()}`).join('\n');
  return { pedido: String(order.id).slice(0, 8).toUpperCase(), total: money(order.total, order.moneda || 'MXN'), fecha: mxDate(order.pagado_at || Date.now()), resumen };
}

export function createSiteMail({ db, resendKey, enabled, sendGmail, log = console.log, now = Date.now, fetchImpl = fetch, look = async () => ({}) }) {
  const recipient = Object.fromEntries(Object.entries(SITE_MAIL_CAPS.perRecipientHour).map(([e, n]) => [e, createLimiter(n, 3600_000, now)]));
  const perSite = createLimiter(SITE_MAIL_CAPS.perSiteDay, 86400_000, now);
  const on = () => Boolean(enabled() && db && resendKey);

  const list = async (projectId) => {
    const { data, error } = await db.from(TABLE).select(COLS).eq('project_id', projectId);
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  const get = async (projectId, event) => {
    const { data, error } = await db.from(TABLE).select(COLS).eq('project_id', projectId).eq('event', event).maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? null;
  };
  /** Guarda una plantilla ya validada; los colores (enlace y fondo) son del sitio: se copian a sus otras plantillas. */
  const save = async (projectId, t) => {
    const at = new Date(now()).toISOString();
    const put = (row) => db.from(TABLE).upsert({ project_id: projectId, ...row, updated_at: at }, { onConflict: 'project_id,event' });
    const copy = (style) => db.from(TABLE).update(style).eq('project_id', projectId).neq('event', t.event);
    let { error } = await put(t);
    let style = { band: t.band, bg: t.bg, logo: t.logo };
    if (error && noBg(error)) {   // sin la migración 20240178: se guarda todo menos el fondo
      log(`[correo-sitio] ${projectId} · sin columna bg (falta la migración 20240178): el fondo no se guardó`);
      const { bg: _bg, ...rest } = t;
      ({ error } = await put(rest));
      ({ bg: _bg, ...style } = style);
    }
    if (error) throw new Error(error.message);
    const { error: e2 } = await copy(style);
    if (e2) log(`[correo-sitio] ${projectId} · estilo no copiado: ${e2.message}`);
  };

  /**
   * Manda UN correo de un evento. `google` = { ok, accessToken } del sitio (o null). `test` salta los topes (prueba del dueño).
   * `template` opcional (vista de Ajustes); si no, la guardada o la de fábrica. → { sent, reason?, via? }
   */
  const send = async ({ projectId, event, to, values, link = null, google = null, replyTo = null, test = false, template = null }) => {
    if (!on()) return { sent: false, reason: 'off' };
    if (!isEmail(to)) return { sent: false, reason: 'no_recipient' };
    const row = template ?? (await get(projectId, event).catch((e) => { log(`[correo-sitio] ${projectId} · plantilla no legible: ${e.message}`); return null; }));
    if (event === 'form_ack' && !test && !row?.enabled) return { sent: false, reason: 'disabled' };
    if (!test) {
      if (!recipient[event](`${projectId}|${to.toLowerCase()}`)) { log(`[correo-sitio] ${projectId} · ${event} · tope por destinatario: no se mandó`); return { sent: false, reason: 'capped' }; }
      if (!perSite(projectId)) { log(`[correo-sitio] ${projectId} · ${event} · tope de ${SITE_MAIL_CAPS.perSiteDay} al día: no se mandó`); return { sent: false, reason: 'capped' }; }
    }
    const v = row ? validateMailTemplate({ ...row, event }) : null;
    const t = v?.template ?? { ...MAIL_DEFAULTS[event], event, band: row?.band, bg: row?.bg, logo: row?.logo };
    // La letra y el logo salen del propio sitio (server/siteLook.js); si no se pueden leer, el correo sale igual con letra base.
    const lk = await look(projectId).catch((e) => { log(`[correo-sitio] ${projectId} · estilo del sitio no legible: ${e?.message ?? e}`); return {}; });
    const mail = renderSiteMail(t, values, link, lk);
    const subject = test ? `[Prueba] ${mail.subject}` : mail.subject;
    if (google?.ok && sendGmail) {
      if (await sendGmail({ accessToken: google.accessToken, to, subject, html: mail.html, replyTo })) return { sent: true, via: 'gmail' };
      log(`[correo-sitio] ${projectId} · ${event} · Gmail no aceptó, se usa Resend`);
    }
    const r = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: noreplyFrom(values?.negocio), to: [to], subject, html: mail.html, text: mail.text, ...(isEmail(replyTo) ? { reply_to: replyTo } : {}) }),
    }).catch(() => null);
    if (!r?.ok) { log(`[correo-sitio] ${projectId} · ${event} · Resend no aceptó (${r?.status ?? 'sin respuesta'})`); return { sent: false, reason: 'failed' }; }
    return { sent: true, via: 'resend' };
  };

  return { on, list, get, save, send };
}
