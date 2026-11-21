// ---------------------------------------------------------------------------
// Alertas diarias del CRM (C3). Cada mañana (8:00 Ciudad de México) cada persona del equipo recibe lo que se le escapa:
// una notificación por alerta y UN correo con todo junto. El admin recibe un resumen de todo el equipo.
// Las reglas son las del Analista (server/analyst.js, con ventanas más cortas); aquí sólo se reparten y se entregan.
// Nunca modifica datos del CRM: escribe notificaciones y su propio registro (crm_alert_log) para no repetir nada el mismo día.
// ---------------------------------------------------------------------------
import { buildFindings, dismissFilter } from './analyst.js';
import { gatherAnalystData } from './analystData.js';
import { emailBand } from './clientInvite.js';
import { registerClock, mexicoClock } from './clock.js';

export const DAILY_HOUR = 8;
export const DAILY_RULES = ['payment_late', 'monthly_missing', 'task_overdue', 'lead_stale', 'deal_deadline', 'client_request', 'project_no_update', 'person_inactive'];
// Brief C3: deadline a 3 días, lead tomado sin tocar 3 días (el Analista cuenta «más de N»: 2), pedido del cliente a 2 días.
export const DAILY_LIMITS = { DEADLINE_WINDOW_DAYS: 3, STALE_LEAD_DAYS: 2, CLIENT_REQUEST_DAYS: 2, NO_UPDATE_DAYS: 7, CAP: 50 };
const MONEY_RULES = ['payment_late', 'monthly_missing'];
const MONEY_ROLES = ['admin', 'finanzas'];                       // quien ve dinero en el sistema
const NIL = '00000000-0000-0000-0000-000000000000';
const MAX_IN_EMAIL = 40;
const ruleOf = (f) => String(f.key).split(':')[0];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A quién le toca una alerta (ids). Los admins no entran aquí: reciben el resumen. */
export function recipientsOf(f, data) {
  const find = (list, id) => (Array.isArray(list) ? list : []).find((x) => x.id === id);
  const project = (gid) => (data.projects ?? []).find((p) => p.group_id === gid);
  let ids = [];
  switch (ruleOf(f)) {
    case 'payment_late': case 'monthly_missing': ids = (data.people ?? []).filter((p) => p.role === 'finanzas').map((p) => p.id); break;
    case 'task_overdue': ids = [find(data.tasks, f.ref?.id)?.assignee_id]; break;
    case 'lead_stale': ids = [find(data.leads, f.ref?.id)?.owner_id]; break;
    case 'deal_deadline': ids = [find(data.openDeals, f.ref?.id)?.seller_id]; break;
    case 'client_request': { const p = project(find(data.changeRequests, f.ref?.id)?.group_id); ids = p ? [...p.dev_ids, p.seller_id] : []; break; }
    case 'project_no_update': ids = project(f.ref?.id)?.dev_ids ?? []; break;
    default: ids = [];
  }
  return [...new Set(ids.filter(Boolean))];
}

/** Reparte los hallazgos: { perUser: Map(id → {person, items}), admins, all }. Sólo gente del equipo; dinero sólo a admin y finanzas. */
export function planAlerts(data, findings) {
  const team = new Map((data.people ?? []).map((p) => [p.id, p]));
  const perUser = new Map();
  for (const f of findings) {
    for (const uid of recipientsOf(f, data)) {
      const person = team.get(uid);
      if (!person || person.role === 'admin') continue;
      if (MONEY_RULES.includes(ruleOf(f)) && !MONEY_ROLES.includes(person.role)) continue;
      if (!perUser.has(uid)) perUser.set(uid, { person, items: [] });
      perUser.get(uid).items.push(f);
    }
  }
  return { perUser, admins: (data.people ?? []).filter((p) => p.role === 'admin'), all: findings };
}

export function dailyEmail({ name, items, summary = false, base = process.env.APP_URL || 'https://nebustudio.app' }) {
  const shown = items.slice(0, MAX_IN_EMAIL);
  const rest = items.length - shown.length;
  const n = items.length;
  const subject = summary ? `Resumen del equipo: ${n} alerta${n === 1 ? '' : 's'} en el CRM` : `Tienes ${n} alerta${n === 1 ? '' : 's'} en el CRM`;
  const li = shown.map((f) => `<li style="margin:0 0 12px"><strong>${esc(f.title)}</strong><br><span style="color:#555">${esc(f.detail)}</span></li>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4;font-family:Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:6px;overflow:hidden">
${emailBand('Nebu Studio')}
<tr><td style="padding:28px">
<p style="margin:0 0 16px">${name ? `Hola ${esc(name)},` : 'Hola,'} ${summary ? 'esto es lo que se está escapando en el equipo hoy:' : 'esto es lo que se te está escapando hoy:'}</p>
<ul style="padding-left:18px;margin:0 0 16px">${li}</ul>${rest > 0 ? `<p style="color:#555">Y ${rest} más en el CRM.</p>` : ''}
<p style="margin:20px 0 0"><a href="${esc(base)}" style="background:#0d0d0d;color:#fff;padding:10px 18px;text-decoration:none;border-radius:4px">Abrir el CRM</a></p>
<p style="margin:24px 0 0;font-size:12px;color:#888">Puedes apagar este correo en Ajustes → Notificaciones.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Envío real por Resend con la llave del CRM. Lanza si Resend no acepta. */
export function resendSender({ apiKey, from = 'Nebu Studio <noreply@nebustudio.com>', fetchImpl = fetch }) {
  return async ({ to, subject, html }) => {
    const r = await fetchImpl('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject, html }) });
    if (!r.ok) throw new Error(`Resend HTTP ${r.status}`);
  };
}

/**
 * Una corrida. `force` (admin a mano): ignora la hora y la marca de «ya corrió hoy», pero NO el registro por alerta ni el del
 * correo: correrla dos veces el mismo día no duplica nada. `sendMail` = null → sólo notificaciones.
 */
export async function runDailyAlerts({ db, sendMail = null, now = new Date(), force = false }) {
  const { day, hour } = mexicoClock(now);
  if (!force) {
    if (hour < DAILY_HOUR) return { skipped: 'early' };
    const { data: done, error } = await db.from('crm_alert_log').select('key').eq('day', day).eq('user_id', NIL).eq('key', '_run');
    if (error) return { error: 'No se pudo leer el registro de alertas (¿falta la migración 20240156?).' };
    if (done?.length) return { skipped: 'done' };
  }

  const { data, warnings } = await gatherAnalystData(db, now);
  const { data: dismissed } = await db.from('crm_analyst_dismissed').select('key');
  const findings = dismissFilter(buildFindings(data, DAILY_LIMITS), (dismissed ?? []).map((d) => d.key)).filter((f) => DAILY_RULES.includes(ruleOf(f)));
  const { perUser, admins, all } = planAlerts(data, findings);

  const { data: prefRows, error: prefErr } = await db.from('profiles').select('id, crm_daily_email');
  const wantsEmail = (id) => prefErr || !(prefRows ?? []).some((p) => p.id === id && p.crm_daily_email === false);   // sin la columna: encendido

  const out = { day, alerts: findings.length, notifications: 0, emails: 0, errors: [], warnings };
  const claim = async (userId, key) => {                          // true = es nueva hoy; false = ya se avisó
    const { error } = await db.from('crm_alert_log').insert({ day, user_id: userId, key });
    if (!error) return true;
    if (error.code === '23505') return false;
    throw new Error(error.message);
  };
  const release = (userId, key) => db.from('crm_alert_log').delete().eq('day', day).eq('user_id', userId).eq('key', key);
  const notify = async (userId, key, title, body, payload) => {
    try {
      if (!(await claim(userId, key))) return;
      const { error } = await db.from('notifications').insert({ user_id: userId, type: 'crm_alert', title, body, payload: { ...payload, day }, read: false });
      if (error) { await release(userId, key); throw new Error(error.message); }
      out.notifications += 1;
    } catch (err) { out.errors.push(`notificación ${key}: ${err.message}`); }
  };
  const mail = async (person, items, summary) => {
    if (!sendMail || !person.email || !items.length || !wantsEmail(person.id)) return;
    try {
      if (!(await claim(person.id, '_email'))) return;
      try { await sendMail({ to: person.email, ...dailyEmail({ name: person.name, items, summary }) }); out.emails += 1; }
      catch (err) { await release(person.id, '_email'); throw err; }
    } catch (err) { out.errors.push(`correo ${person.id}: ${err.message}`); }
  };

  for (const { person, items } of perUser.values()) {
    for (const f of items) await notify(person.id, f.key, f.title, f.detail, { key: f.key, ref: f.ref });
    await mail(person, items, false);
  }
  for (const admin of admins) {
    if (all.length) await notify(admin.id, 'summary', `Resumen diario del CRM: ${all.length} alerta${all.length === 1 ? '' : 's'}`, all.slice(0, 5).map((f) => f.title).join(' · '), { key: 'summary' });
    await mail(admin, all, true);
  }

  const cutoff = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  await db.from('crm_alert_log').delete().lt('day', cutoff);
  if (!force && out.errors.length === 0) await claim(NIL, '_run').catch(() => {});
  return out;
}

/** Arranca el reloj: cada 10 minutos mira si ya son las 8:00 en CDMX y si hoy aún no corrió. */
export function startDailyAlerts({ db, sendMail }) {
  return registerClock({ name: 'daily-alerts', everyMs: 10 * 60_000, run: async () => {
    const out = await runDailyAlerts({ db, sendMail });
    if (!out.skipped) console.log(`[daily-alerts] ${JSON.stringify({ ...out, warnings: undefined })}`);
  } });
}
