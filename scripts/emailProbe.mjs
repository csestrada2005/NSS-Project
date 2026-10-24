/**
 * emailProbe.mjs — E0 del diseño de correos (2026-10-24): ¿se puede escribir SMTP y plantillas de Auth de un proyecto
 * por la API de gestión, crear una llave de Resend restringida, y mandar el correo de confirmación por Resend?
 * Escribe en el Supabase de UN proyecto de PRUEBA (no en la DB principal de Wyrd) y lo RESTAURA al terminar.
 * Nunca imprime el token de gestión, la llave de Resend ni las llaves del proyecto (`show` las enmascara).
 * HERRAMIENTA DE DIAGNÓSTICO: se queda en el repo para cuando algo de los correos de cuenta falle (ref y correo son argumentos).
 * Uso (Shell de Render, desde la raíz):  node scripts/emailProbe.mjs <ref-del-proyecto> <correo-de-prueba>
 * Necesita SUPABASE_MANAGEMENT_TOKEN y RESEND_API_KEY (acceso completo: dominios y llaves) en el entorno;
 * RESEND_SEND_KEY (sólo envío) es la contraseña del SMTP; si falta, usa RESEND_API_KEY.
 */
const [ref, email] = process.argv.slice(2);
const MGMT = process.env.SUPABASE_MANAGEMENT_TOKEN;
const RESEND = process.env.RESEND_API_KEY;
const SEND_KEY = process.env.RESEND_SEND_KEY || RESEND;
if (!/^[a-z]{20}$/.test(ref || '') || !/^[^@\s]+@[^@\s]+$/.test(email || '')) { console.error('Uso: node scripts/emailProbe.mjs <ref> <correo>'); process.exit(1); }
if (!MGMT || !RESEND) { console.error('Falta SUPABASE_MANAGEMENT_TOKEN o RESEND_API_KEY'); process.exit(1); }

const SECRET = /pass|secret|key|token|jwt/i;
const show = (o) => JSON.stringify(o, (k, v) => (SECRET.test(k) && v ? '***' : v));
const say = (n, msg) => console.log(`[${n}] ${msg}`);
const api = `https://api.supabase.com/v1/projects/${ref}`;
const mh = { Authorization: `Bearer ${MGMT}`, 'Content-Type': 'application/json' };
const call = async (url, init) => { const r = await fetch(url, init); let b = null; try { b = await r.json(); } catch {} return { status: r.status, body: b }; };
const getCfg = async () => (await call(`${api}/config/auth`, { headers: mh }));
const patch = (body) => call(`${api}/config/auth`, { method: 'PATCH', headers: mh, body: JSON.stringify(body) });
const changed = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

const TEMPLATE = '<h2>Wyrd E0</h2><p>Prueba de plantilla. <a href="{{ .ConfirmationURL }}">Confirmar</a></p>';
const FIELDS_RE = /smtp|mailer|hook_send_email|rate_limit_email|disable_signup|mailer_autoconfirm/i;
let snap = null;
let userId = null;
let restoreKeys = new Set();

try {
  // 1. Leer
  const g = await getCfg();
  say('1 leer', `http ${g.status}`);
  if (g.status !== 200) { console.log(show(g.body)); process.exit(2); }
  snap = g.body;
  const present = Object.keys(snap).filter((k) => FIELDS_RE.test(k)).sort();
  say('1 leer', `campos de correo/SMTP presentes (${present.length}): ${present.join(', ')}`);
  say('1 leer', `smtp_host=${snap.smtp_host ?? null} disable_signup=${snap.disable_signup} mailer_autoconfirm=${snap.mailer_autoconfirm} rate_limit_email_sent=${snap.rate_limit_email_sent}`);

  // 2. Escribir asunto + plantilla de confirmación, releer, comparar TODO
  const w2 = { mailer_subjects_confirmation: 'Wyrd E0 prueba', mailer_templates_confirmation_content: TEMPLATE };
  Object.keys(w2).forEach((k) => restoreKeys.add(k));
  const p2 = await patch(w2);
  const g2 = await getCfg();
  const ch2 = changed(snap, g2.body);
  ch2.forEach((k) => restoreKeys.add(k));
  say('2 un campo', `patch http ${p2.status}; campos que cambiaron: ${ch2.join(', ') || '(ninguno)'} (esperado: los 2 escritos)`);
  for (const k of ch2.filter((k) => !(k in w2))) say('2 un campo', `extra ${k}: antes=${show(snap[k])?.slice(0, 120)} después=${show(g2.body[k])?.slice(0, 120)}`);

  // 3. SMTP de Resend
  const w3 = { smtp_host: 'smtp.resend.com', smtp_port: '465', smtp_user: 'resend', smtp_pass: SEND_KEY, smtp_admin_email: 'noreply@nebustudio.com', smtp_sender_name: 'Wyrd E0' };
  Object.keys(w3).forEach((k) => restoreKeys.add(k));
  const p3 = await patch(w3);
  const g3 = await getCfg();
  say('3 smtp', `patch http ${p3.status}${p3.status >= 400 ? ' ' + show(p3.body) : ''}`);
  say('3 smtp', `releído: ${show({ host: g3.body.smtp_host, port: g3.body.smtp_port, user: g3.body.smtp_user, pass: g3.body.smtp_pass, from: g3.body.smtp_admin_email })}; cambiaron: ${changed(g2.body, g3.body).join(', ')}`);

  // 4. Llave de Resend restringida (se borra enseguida)
  const rh = { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' };
  const doms = await call('https://api.resend.com/domains', { headers: rh });
  const dom = doms.body?.data?.find?.((d) => d.name === 'nebustudio.com');
  say('4 llave', `dominios http ${doms.status}; nebustudio.com ${dom ? `estado ${dom.status}` : 'NO encontrado'}${doms.status >= 400 ? ' ' + show(doms.body) : ''}`);
  if (dom) {
    const k = await call('https://api.resend.com/api-keys', { method: 'POST', headers: rh, body: JSON.stringify({ name: 'wyrd-e0-prueba', permission: 'sending_access', domain_id: dom.id }) });
    say('4 llave', `crear restringida http ${k.status}${k.status >= 400 ? ' ' + show(k.body) : ''}`);
    if (k.body?.id) { const d = await call(`https://api.resend.com/api-keys/${k.body.id}`, { method: 'DELETE', headers: rh }); say('4 llave', `borrar http ${d.status}`); }
  }

  // 5. Extensiones
  const q = await call(`${api}/database/query`, { method: 'POST', headers: mh, body: JSON.stringify({ query: "select name, default_version, installed_version from pg_available_extensions where name in ('pg_net','pg_cron') order by 1" }) });
  say('5 extensiones', `http ${q.status} ${show(q.body)}`);

  // 6. Punta a punta: usuario sin confirmar + reenvío del correo de confirmación
  const keys = await call(`${api}/api-keys`, { headers: mh });
  const anon = keys.body?.find?.((x) => x.name === 'anon')?.api_key;
  const svc = keys.body?.find?.((x) => x.name === 'service_role')?.api_key;
  if (!anon || !svc) { say('6 correo', `sin llaves del proyecto (http ${keys.status})`); } else {
    await new Promise((r) => setTimeout(r, 15000));
    const pre = (await getCfg()).body || {};
    say('6 correo', `justo antes de mandar: asunto=${pre.mailer_subjects_confirmation} smtp_host=${pre.smtp_host} smtp_admin_email=${pre.smtp_admin_email} hook_send_email_enabled=${pre.hook_send_email_enabled}`);
    const base = `https://${ref}.supabase.co/auth/v1`;
    const u = await call(`${base}/admin/users`, { method: 'POST', headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: `E0-${Math.random().toString(36).slice(2)}Aa1!`, email_confirm: false }) });
    userId = u.body?.id;
    say('6 correo', `crear usuario sin confirmar http ${u.status}${u.status >= 400 ? ' ' + show(u.body) : ''}`);
    const r = await call(`${base}/resend`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'signup', email }) });
    say('6 correo', `reenviar confirmación http ${r.status}${r.status >= 400 ? ' ' + show(r.body) : ''}`);
    say('6 correo', `revisa ${email}: asunto esperado «Wyrd E0 prueba», remitente «Wyrd E0 <noreply@nebustudio.com>» (mira también spam)`);
  }
} catch (e) {
  console.error('ERROR del script:', e?.message || e);
} finally {
  // Limpieza: borrar usuario de prueba y restaurar sólo los campos escritos
  const keys = await call(`${api}/api-keys`, { headers: mh }).catch(() => null);
  const svc = keys?.body?.find?.((x) => x.name === 'service_role')?.api_key;
  if (userId && svc) { const d = await call(`https://${ref}.supabase.co/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers: { apikey: svc, Authorization: `Bearer ${svc}` } }); say('limpieza', `borrar usuario http ${d.status}`); }
  if (snap) {
    const back = {};
    for (const k of restoreKeys) back[k] = snap[k] ?? null;
    const p = await patch(back);
    const after = (await getCfg()).body || {};
    const diff = changed(snap, after).filter((k) => !SECRET.test(k));
    say('limpieza', `restaurar http ${p.status}; diferencias contra el inicio (sin secretos): ${diff.join(', ') || '(ninguna)'}; smtp_host ahora=${after.smtp_host ?? null}`);
  }
}
