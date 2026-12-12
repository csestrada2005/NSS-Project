// Admin de la plataforma: aprobar y quitar roles, equipo, pantalla Errores, reasignar, invitar clientes, analista, alertas y bases huérfanas. Todo con sesión y sólo admin.
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import { planRoleDecision } from '../roleDecision.js';
import { reassignEntry, roleEntry, writeAudit } from '../audit.js';
import { clientIp, trustedHops } from '../clientIp.js';
import { planRoleGrant, planRoleRevoke } from '../roleGrant.js';
import { planUserDelete, isForeignKeyError } from '../userDelete.js';
import { runAnalyst, anthropicAnalystAI } from '../analystRun.js';
import { runDailyAlerts } from '../dailyAlerts.js';
import { planReassign } from '../reassign.js';
import { planClientInvite, planDealInvite, planPartnerInvite, inviteEmail, normalizeEmail } from '../clientInvite.js';
import { findOrphanDatabases } from '../ensureProjectDb.js';
import { refFromSupabaseUrl } from '../projectDelete.js';

export function registerAdmin(app, deps) {
  const { ANTHROPIC_API_KEY, SUPABASE_MANAGEMENT_TOKEN, SUPABASE_ORG_ID, SUPABASE_URL, appUrl, crmMailer, logCrm, managementHeaders, requirePlatformAdmin, supabaseAdmin } = deps;

  app.get('/api/admin/pending-users', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, email, pending_role, avatar_url')
      .not('pending_role', 'is', null)
      .is('role', null)
      .eq('role_approved', false);
    if (error) {
      logCrm('[admin] pending-users error:', error);
      return res.status(500).json({ error: 'Could not load pending users' });
    }
    res.json({ users: data ?? [] });
  });

  app.post('/api/admin/users/:userId/role-decision', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { userId } = req.params;
    const { data: target, error: readError } = await supabaseAdmin
      .from('profiles')
      .select('id, email, role, pending_role, role_approved')
      .eq('id', userId)
      .maybeSingle();
    if (readError) {
      logCrm('[admin] role-decision read error:', readError);
      return res.status(500).json({ error: 'Could not load user' });
    }
    const plan = planRoleDecision(target, req.body?.decision);
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

    const { error: writeError } = await supabaseAdmin
      .from('profiles')
      .update(plan.update)
      .eq('id', userId);
    if (writeError) {
      logCrm('[admin] role-decision write error:', writeError);
      return res.status(500).json({ error: 'Could not save decision' });
    }
    // El aviso al usuario no bloquea la decisión ya escrita.
    const { error: notifyError } = await supabaseAdmin
      .from('notifications')
      .insert({ user_id: userId, ...plan.notification, read: false });
    if (notifyError) logCrm('[admin] role-decision notification error:', notifyError);
    await writeAudit(supabaseAdmin, roleEntry({ actorId: req.userId, userId, action: req.body?.decision === 'approve' ? 'role_approved' : 'role_rejected',
      before: null, after: plan.update.role ?? null, extra: { old: { pending_role: target.pending_role } } }));

    res.json({ ok: true, role: plan.update.role ?? null });
  });

  // CRM 2c-1: el equipo (sin clientes) y la pantalla «Roles». Un admin sólo lee su propia fila de profiles, así que la lista
  // sale del servidor. Quién puede dar qué rol vive en server/roleGrant.js.
  app.get('/api/admin/team', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, email, role, pending_role, last_seen, avatar_url')
      .or('role.is.null,role.neq.cliente')
      .order('created_at', { ascending: true });
    if (error) {
      logCrm('[admin] team error:', error);
      return res.status(500).json({ error: 'Could not load team' });
    }
    res.json({ users: data ?? [] });
  });


  // B4: pantalla «Errores» (sólo admin de plataforma). Últimos 7 días agrupados por área + ruta + mensaje.
  app.get('/api/admin/errors', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const { data, error } = await supabaseAdmin.from('app_error_log').select('id, first_at, last_at, count, area, route, status, message, user_id, resolved_at').gte('last_at', since).order('last_at', { ascending: false }).limit(1000);
    if (error) { console.error('[errors] read:', error.message); return res.status(500).json({ error: 'Could not load errors' }); }
    const ids = [...new Set((data ?? []).map((r) => r.user_id).filter(Boolean))];
    const { data: people } = ids.length ? await supabaseAdmin.from('profiles').select('id, full_name, email').in('id', ids) : { data: [] };
    const who = new Map((people ?? []).map((p) => [p.id, p.full_name || p.email || 'Persona']));
    const groups = new Map();
    for (const r of data ?? []) {
      const key = [r.area, r.route, r.message].join('|');
      const g = groups.get(key) ?? { ids: [], area: r.area, route: r.route, status: r.status, message: r.message, count: 0, first_at: r.first_at, last_at: r.last_at, users: [], resolved: true };
      g.ids.push(r.id); g.count += r.count;
      if (r.first_at < g.first_at) g.first_at = r.first_at;
      if (r.last_at > g.last_at) g.last_at = r.last_at;
      if (r.user_id && who.has(r.user_id) && !g.users.includes(who.get(r.user_id))) g.users.push(who.get(r.user_id));
      if (!r.resolved_at) g.resolved = false;
      groups.set(key, g);
    }
    res.json({ groups: [...groups.values()].sort((a, b) => (a.resolved - b.resolved) || (b.last_at > a.last_at ? 1 : -1)) });
  });

  app.post('/api/admin/errors/resolve', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string').slice(0, 200) : [];
    if (!ids.length) return res.status(400).json({ error: 'ids required' });
    const { error } = await supabaseAdmin.from('app_error_log').update({ resolved_at: new Date().toISOString(), resolved_by: req.userId }).in('id', ids);
    if (error) { console.error('[errors] resolve:', error.message); return res.status(500).json({ error: 'Could not save' }); }
    res.json({ ok: true });
  });

  // B4: ruta de prueba, sólo admin: lanza un error a propósito para ver que llega a la pantalla (?m=texto lo pone en el mensaje).
  app.get('/api/admin/error-test', async (req, res, next) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    next(new Error(String(req.query.m ?? 'Prueba de error B4').slice(0, 300)));
  });

  // Para medir TRUSTED_PROXY_HOPS en vivo: la cabecera cruda y la IP que sale con la configuración actual.
  app.get('/api/admin/whoami-ip', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    res.json({ xForwardedFor: req.headers['x-forwarded-for'] ?? null, socket: req.socket.remoteAddress ?? null, hops: trustedHops(), ip: clientIp(req) });
  });

  app.post('/api/admin/users/:userId/role', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { userId } = req.params;
    const { data: target, error: readError } = await supabaseAdmin
      .from('profiles')
      .select('id, email, role')
      .eq('id', userId)
      .maybeSingle();
    if (readError) {
      logCrm('[admin] role grant read error:', readError);
      return res.status(500).json({ error: 'Could not load user' });
    }
    const plan = planRoleGrant({ actorId: req.userId, target, role: req.body?.role });
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

    const { error: writeError } = await supabaseAdmin.from('profiles').update(plan.update).eq('id', userId);
    if (writeError) {
      logCrm('[admin] role grant write error:', writeError);
      return res.status(500).json({ error: 'Could not save role' });
    }
    const { error: notifyError } = await supabaseAdmin.from('notifications').insert({ user_id: userId, ...plan.notification, read: false });
    if (notifyError) logCrm('[admin] role grant notification error:', notifyError);
    await writeAudit(supabaseAdmin, roleEntry({ actorId: req.userId, userId, action: 'role_granted', before: target.role, after: plan.update.role }));
    res.json({ ok: true, role: plan.update.role });
  });

  app.post('/api/admin/users/:userId/revoke', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { userId } = req.params;
    const { data: target, error: readError } = await supabaseAdmin.from('profiles').select('id, role').eq('id', userId).maybeSingle();
    if (readError) {
      logCrm('[admin] role revoke read error:', readError);
      return res.status(500).json({ error: 'Could not load user' });
    }
    const plan = planRoleRevoke({ actorId: req.userId, target });
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error });
    const { error: writeError } = await supabaseAdmin.from('profiles').update(plan.update).eq('id', userId);
    if (writeError) {
      logCrm('[admin] role revoke write error:', writeError);
      return res.status(500).json({ error: 'Could not remove access' });
    }
    const { error: notifyError } = await supabaseAdmin.from('notifications').insert({ user_id: userId, ...plan.notification, read: false });
    if (notifyError) logCrm('[admin] role revoke notification error:', notifyError);
    await writeAudit(supabaseAdmin, roleEntry({ actorId: req.userId, userId, action: 'role_revoked', before: target.role, after: null }));
    res.json({ ok: true });
  });

  // Eliminar a una persona (admin). DEFINITIVO: ver server/userDelete.js. Se rechaza si tiene proyectos de Wyrd (se borrarían con su cuenta)
  // o historial en el CRM (la base lo impide por llave foránea); en esos casos se usa «Quitar acceso».
  app.delete('/api/admin/users/:userId', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { userId } = req.params;
    const { data: target, error: readError } = await supabaseAdmin.from('profiles').select('id, role').eq('id', userId).maybeSingle();
    if (readError) {
      logCrm('[admin] user delete read error:', readError);
      return res.status(500).json({ error: 'Could not load user' });
    }
    const plan = planUserDelete({ actorId: req.userId, target });
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error, code: plan.code });
    const { count, error: countError } = await supabaseAdmin.from('forge_projects').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (countError) {
      logCrm('[admin] user delete projects check error:', countError);
      return res.status(500).json({ error: 'Could not check the projects of this user' });
    }
    if ((count ?? 0) > 0) return res.status(409).json({ error: 'User has Wyrd projects', code: 'has_projects' });
    const { error: delError } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (delError) {
      if (isForeignKeyError(delError)) return res.status(409).json({ error: 'User has history in the CRM', code: 'has_activity' });
      logCrm('[admin] user delete error:', delError);
      return res.status(500).json({ error: 'Could not delete user' });
    }
    console.log(`[admin] user ${userId} deleted by ${req.userId}`);
    res.json({ ok: true });
  });

  // CRM Agente analista (sólo admin): lee el CRM, aplica reglas fijas y pide la lectura a la IA. NUNCA modifica datos; lo único que
  // escribe es el propio reporte. Máximo 5 corridas en 24 h. Toda la lógica vive en server/analystRun.js (probada con base e IA simuladas).
  app.post('/api/admin/analyst/run', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Server misconfigured: API Key missing.' });
    try {
      const out = await runAnalyst({ db: supabaseAdmin, ai: anthropicAnalystAI(ANTHROPIC_API_KEY), userId: req.userId });
      res.status(out.status).json(out.body);
    } catch (err) {
      logCrm('[analyst] run failed:', err);
      res.status(500).json({ error: 'No se pudo completar el análisis.' });
    }
  });

  // CRM C3: alertas diarias. Las manda solo el reloj a las 8:00 de CDMX (abajo, al arrancar); esta ruta (sólo admin) fuerza una corrida
  // a mano. Correrla dos veces el mismo día no duplica nada (registro crm_alert_log). Lógica en server/dailyAlerts.js.

  app.post('/api/admin/alerts/run', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    try {
      const out = await runDailyAlerts({ db: supabaseAdmin, sendMail: crmMailer(), force: true });
      res.status(out.error ? 500 : 200).json(out);
    } catch (err) {
      logCrm('[daily-alerts] forced run failed:', err);
      res.status(500).json({ error: 'No se pudieron correr las alertas.' });
    }
  });

  // CRM 2c-2: el admin pasa un lead o un deal a otro vendedor. La regla vive en server/reassign.js; aquí se escribe con la
  // llave de servidor (el candado de contacts deja pasar al servidor) y se avisa a los dos vendedores.
  app.post('/api/admin/reassign', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { kind, id, toUserId, reason } = req.body ?? {};
    const table = kind === 'lead' ? 'contacts' : kind === 'deal' ? 'deals' : null;
    if (!table || typeof id !== 'string' || typeof toUserId !== 'string') return res.status(400).json({ error: 'kind, id and toUserId are required' });

    const columns = kind === 'lead' ? 'id, name, type, owner_id' : 'id, title, user_id';
    const [rowRes, profRes] = await Promise.all([
      supabaseAdmin.from(table).select(columns).eq('id', id).maybeSingle(),
      supabaseAdmin.from('profiles').select('id, role, full_name, email').eq('id', toUserId).maybeSingle(),
    ]);
    if (rowRes.error || profRes.error) {
      logCrm('[admin] reassign read error:', rowRes.error || profRes.error);
      return res.status(500).json({ error: 'Could not load data' });
    }
    const plan = planReassign({ kind, row: rowRes.data, toProfile: profRes.data });
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

    const { error: writeError } = await supabaseAdmin.from(plan.table).update(plan.update).eq('id', id);
    if (writeError) {
      logCrm('[admin] reassign write error:', writeError);
      return res.status(500).json({ error: 'Could not reassign' });
    }
    const { error: notifyError } = await supabaseAdmin.from('notifications').insert(plan.notifications);
    if (notifyError) logCrm('[admin] reassign notification error:', notifyError);
    const prevId = kind === 'lead' ? rowRes.data.owner_id : rowRes.data.user_id;
    const { data: prev } = prevId ? await supabaseAdmin.from('profiles').select('full_name, email').eq('id', prevId).maybeSingle() : { data: null };
    await writeAudit(supabaseAdmin, reassignEntry({ actorId: req.userId, kind, id,
      from: prevId ? { id: prevId, name: prev?.full_name || prev?.email || null } : null,
      to: { id: toUserId, name: profRes.data.full_name || profRes.data.email || null }, reason }));
    res.json({ ok: true });
  });

  // Invitación de un cliente de Nebu a un proyecto (CRM). Sólo admin. El cliente no necesita correo Nebu: el servidor
  // crea su usuario, le pone `cliente` (el candado de la base no deja que se lo ponga él) y lo liga al proyecto.
  // El correo sale con una llave de Resend propia del CRM (CRM_RESEND_API_KEY), separada de la de Wyrd.
  app.post('/api/admin/clients/invite', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const resendKey = process.env.CRM_RESEND_API_KEY;
    if (!resendKey) return res.status(503).json({ error: 'Invite email is not configured' });
    const email = normalizeEmail(req.body?.email);
    // Dos destinos: un DEAL GANADO (pestaña «Clientes», el flujo nuevo) o un proyecto de la tabla vieja `projects`.
    const dealId = req.body?.dealId;
    const projectId = dealId ? dealId : req.body?.projectId;
    const target = dealId ? 'deals' : 'projects';
    const partner = Boolean(dealId) && req.body?.partner === true;   // «Agregar otra persona»: socio del cliente en el mismo panel
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 120) : '';
    if (!/^[0-9a-f-]{36}$/i.test(String(projectId ?? ''))) return res.status(400).json({ error: dealId ? 'dealId is required' : 'projectId is required' });

    const [{ data: profile, error: profErr }, { data: project, error: projErr }] = await Promise.all([
      supabaseAdmin.from('profiles').select('id, role').eq('email', email).maybeSingle(),
      supabaseAdmin.from(target).select(dealId ? 'id, title, stage, client_profile_id' : 'id, title, client_profile_id').eq('id', projectId ?? '').maybeSingle(),
    ]);
    if (profErr || projErr) {
      logCrm('[admin] client-invite read error:', profErr || projErr);
      return res.status(500).json({ error: 'Could not load invite data' });
    }
    const plan = partner ? planPartnerInvite({ email, dealId }, profile, project) : dealId ? planDealInvite({ email, dealId }, profile, project) : planClientInvite({ email, projectId }, profile, project);
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

    const { data: link, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: plan.linkType,
      email: plan.email,
      options: { redirectTo: appUrl(), ...(fullName ? { data: { full_name: fullName } } : {}) },
    });
    const userId = link?.user?.id;
    const actionLink = link?.properties?.action_link;
    if (linkErr || !userId || !actionLink) {
      logCrm('[admin] client-invite link error:', linkErr?.message);
      return res.status(500).json({ error: 'Could not create the invitation' });
    }

    const { data: updated, error: roleErr } = await supabaseAdmin
      .from('profiles').update({ role: 'cliente', role_approved: true, pending_role: null }).eq('id', userId).select('id');
    if (roleErr || !updated?.length) {
      logCrm('[admin] client-invite role error:', roleErr);
      return res.status(500).json({ error: 'Could not set the client role' });
    }
    const { error: linkProjErr } = partner
      ? await supabaseAdmin.from('crm_deal_partners').upsert({ deal_id: dealId, profile_id: userId, added_by: req.userId }, { onConflict: 'deal_id,profile_id', ignoreDuplicates: true })
      : await supabaseAdmin.from(target).update({ client_profile_id: userId }).eq('id', projectId);
    if (linkProjErr) {
      logCrm('[admin] client-invite project error:', linkProjErr);
      return res.status(500).json({ error: 'Could not link the project' });
    }

    const mail = inviteEmail({ name: fullName, projectName: project.title, link: actionLink });
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.CRM_MAIL_FROM || 'Nebu Studio <noreply@nebustudio.com>', to: [plan.email], subject: mail.subject, html: mail.html }),
    }).catch(() => null);
    if (!sent?.ok) {
      logCrm('[admin] client-invite email failed, status:', sent?.status);
      // El usuario y el vínculo ya quedaron: reintentar es seguro (ya existe, así que sale un enlace de acceso).
      return res.status(502).json({ error: 'Client linked, but the email could not be sent. Try again.' });
    }
    res.json({ ok: true, clientId: userId });
  });

  // Quitar a un socio del panel: deja de ver el proyecto en ese momento (la cuenta se queda; puede ser cliente de otro proyecto).
  app.post('/api/admin/clients/partner/remove', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const { dealId, profileId } = req.body ?? {};
    if (![dealId, profileId].every((v) => /^[0-9a-f-]{36}$/i.test(String(v ?? '')))) return res.status(400).json({ error: 'dealId and profileId are required' });
    const { error } = await supabaseAdmin.from('crm_deal_partners').delete().eq('deal_id', dealId).eq('profile_id', profileId);
    if (error) { logCrm('[admin] partner remove error:', error); return res.status(500).json({ error: 'Could not remove the person' }); }
    res.json({ ok: true });
  });

  // Bases `nebu-…` en Supabase que ningún proyecto reclama (2026-10-13). Sólo
  // las lista, para el admin: borrarlas es decisión humana, en Supabase.
  app.get('/api/admin/orphan-databases', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    if (!SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Database provisioning not configured' });
    try {
      const resp = await fetch('https://api.supabase.com/v1/projects', { headers: managementHeaders() });
      if (!resp.ok) return res.status(502).json({ error: 'supabase_list_failed' });
      const all = await resp.json().catch(() => []);
      const { data: rows, error } = await supabaseAdmin
        .from('forge_projects')
        .select('supabase_project_ref')
        .not('supabase_project_ref', 'is', null);
      if (error) return res.status(500).json({ error: 'projects_read_failed' });
      const orphans = findOrphanDatabases(
        Array.isArray(all) ? all : [],
        (rows ?? []).map((r) => r.supabase_project_ref),
        { orgId: SUPABASE_ORG_ID, mainRef: refFromSupabaseUrl(SUPABASE_URL) }
      );
      console.log(`[DB Orphans] ${orphans.length} sin proyecto${orphans.length ? `: ${orphans.map((o) => o.ref).join(', ')}` : ''}`);
      res.json({ orphans });
    } catch (err) {
      console.error('[DB Orphans] Error:', err.message);
      res.status(500).json({ error: 'orphans_failed' });
    }
  });

}
