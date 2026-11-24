// CRM: juntas, conectores de Google por proyecto, cobros con Stripe y propuestas. Mudado de server.js (B5.8) sin cambiar lógica: el texto de cada ruta es el original.
// Lo que comparte con el resto de server.js llega por `deps` (APP_URL entra como función porque server.js la define después). Las rutas /api/deals/* (flujo viejo) se quedan en server.js.
import { anthropicAnalystAI } from '../analystRun.js';
import { createCharge, startCheckout } from '../crmCharges.js';
import { sendProposal, previewProposalPdf } from '../crmProposals.js';
import { draftProposal } from '../crmProposalDraft.js';
import { accessTokenFor, createMeetEvent, createPlainEvent, sendGmail } from '../googleConnector.js';
import { validateMeetingRequest, planConfirm, confirmationEmail } from '../crmMeetings.js';
import { canToggleGoogle } from '../googleAccess.js';
import { busyBlocks, slotConflicts } from '../googleSite.js';

export function registerCrm(app, deps) {
  const { ANTHROPIC_API_KEY, appUrl, callerIsAdmin, decryptAES256, getCrmStripe, googleClientId, googleConfigured, logCrm, requirePlatformAdmin, supabaseAdmin } = deps;
  // Solicitar junta (Conectores, bloque 2). Todo pasa por aquí: la tabla no tiene políticas para el navegador. Reglas en server/crmMeetings.js.
  const MEETING_ID = /^[0-9a-f-]{36}$/i;
  const meetingView = (m, who) => ({ id: m.id, topic: m.topic, proposed_at: m.proposed_at, duration_min: m.duration_min, status: m.status === 'confirming' ? 'pending' : m.status, meet_url: m.meet_url, mail_sent: m.mail_sent, created_at: m.created_at, requester: who ?? null });
  app.get('/api/crm/meetings', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
    try {
      const admin = await callerIsAdmin(req.userId);
      let q = supabaseAdmin.from('crm_meetings').select('*').order('proposed_at', { ascending: true }).limit(200);
      if (!admin) q = q.eq('requested_by', req.userId);
      const { data: rows, error } = await q;
      if (error) throw error;
      const ids = [...new Set(rows.map((m) => m.requested_by))];
      const { data: people } = ids.length ? await supabaseAdmin.from('profiles').select('id, full_name, email').in('id', ids) : { data: [] };
      const byId = new Map((people ?? []).map((p) => [p.id, { name: p.full_name || p.email, email: p.email }]));
      res.json({ admin, meetings: rows.map((m) => meetingView(m, admin ? byId.get(m.requested_by) : null)) });
    } catch (err) {
      logCrm('[meetings] list error:', err?.message);
      res.status(500).json({ error: 'No se pudieron cargar las juntas' });
    }
  });
  app.post('/api/crm/meetings', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
    const plan = validateMeetingRequest(req.body);
    if (!plan.ok) return res.status(400).json({ error: plan.error });
    try {
      const { data: me } = await supabaseAdmin.from('profiles').select('role, full_name, email').eq('id', req.userId).maybeSingle();
      if (!me?.role) return res.status(403).json({ error: 'Forbidden' });
      // Tope: nadie acumula más de 10 peticiones abiertas (evita llenar la bandeja de los admins).
      const { count } = await supabaseAdmin.from('crm_meetings').select('id', { count: 'exact', head: true }).eq('requested_by', req.userId).in('status', ['pending', 'confirming']);
      if ((count ?? 0) >= 10) return res.status(429).json({ error: 'Ya tienes 10 juntas pendientes. Espera a que las confirmen.' });
      const { data: row, error } = await supabaseAdmin.from('crm_meetings').insert({ requested_by: req.userId, topic: plan.topic, proposed_at: plan.proposedAt, duration_min: plan.durationMin }).select('*').single();
      if (error) throw error;
      // Aviso a los admins (campana) y, si hay llave de correo del CRM, por correo. Si el aviso falla, la petición queda guardada igual.
      const { data: admins } = await supabaseAdmin.from('profiles').select('id, email').eq('role', 'admin');
      const name = me.full_name || me.email;
      if (admins?.length) {
        const { error: nErr } = await supabaseAdmin.from('notifications').insert(admins.map((a) => ({ user_id: a.id, type: 'meeting_request', title: 'Nueva petición de junta', body: `${name}: ${plan.topic}`, payload: { meeting_id: row.id }, read: false })));
        if (nErr) logCrm('[meetings] notify error:', nErr.message);
        const resendKey = process.env.CRM_RESEND_API_KEY;
        if (resendKey) {
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: process.env.CRM_MAIL_FROM || 'Nebu Studio <noreply@nebustudio.com>', to: admins.map((a) => a.email).filter(Boolean), subject: `Petición de junta: ${plan.topic}`, text: `${name} pidió una junta (${plan.topic}) para ${plan.proposedAt}. Confírmala en ${appUrl().replace(/\/+$/, '')}/meetings` }),
          }).catch(() => null);
        }
      }
      res.json({ ok: true, meeting: meetingView(row) });
    } catch (err) {
      logCrm('[meetings] create error:', err?.message);
      res.status(500).json({ error: 'No se pudo guardar la petición' });
    }
  });
  app.post('/api/crm/meetings/:id/cancel', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
    if (!MEETING_ID.test(req.params.id)) return res.status(400).json({ error: 'Junta inválida' });
    try {
      const admin = await callerIsAdmin(req.userId);
      let q = supabaseAdmin.from('crm_meetings').update({ status: 'cancelled' }).eq('id', req.params.id).eq('status', 'pending');
      if (!admin) q = q.eq('requested_by', req.userId);
      const { data, error } = await q.select('id');
      if (error) throw error;
      if (!data?.length) return res.status(409).json({ error: 'Esa junta ya no se puede cancelar' });
      res.json({ ok: true });
    } catch (err) {
      logCrm('[meetings] cancel error:', err?.message);
      res.status(500).json({ error: 'No se pudo cancelar' });
    }
  });
  app.post('/api/crm/meetings/:id/confirm', async (req, res) => {
    if (!googleConfigured()) return res.status(503).json({ error: 'Google no está configurado', code: 'GOOGLE_NOT_CONFIGURED' });
    if (!MEETING_ID.test(req.params.id)) return res.status(400).json({ error: 'Junta inválida' });
    if (!(await requirePlatformAdmin(req, res))) return;
    const id = req.params.id;
    try {
      const { data: meeting } = await supabaseAdmin.from('crm_meetings').select('*').eq('id', id).maybeSingle();
      const plan = planConfirm(meeting);
      if (!plan.ok) return res.status(plan.status).json({ error: plan.error });
      const { data: conn } = await supabaseAdmin.from('google_connections').select('refresh_token_enc, status').eq('user_id', req.userId).maybeSingle();
      if (!conn || conn.status !== 'connected') return res.status(409).json({ error: 'Conecta tu Google primero (Ajustes > Conectores en el studio).', code: 'GOOGLE_NOT_CONNECTED' });
      // Se reserva la junta ANTES de hablar con Google: un segundo clic (u otro admin) no puede crear un segundo evento.
      const { data: claimed, error: claimErr } = await supabaseAdmin.from('crm_meetings').update({ status: 'confirming', confirmed_by: req.userId }).eq('id', id).eq('status', 'pending').select('id');
      if (claimErr) throw claimErr;
      if (!claimed?.length) return res.status(409).json({ error: 'Esa junta ya no está pendiente' });
      const release = (extra = {}) => supabaseAdmin.from('crm_meetings').update({ status: 'pending', confirmed_by: null, ...extra }).eq('id', id);
      const tok = await accessTokenFor({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, refreshToken: decryptAES256(conn.refresh_token_enc) });
      if (!tok.ok) {
        await release();
        if (tok.revoked) await supabaseAdmin.from('google_connections').update({ status: 'revoked' }).eq('user_id', req.userId);
        return res.status(409).json({ error: tok.revoked ? 'Google ya no te da acceso. Conéctalo de nuevo en Ajustes > Conectores.' : 'No se pudo hablar con Google. Intenta de nuevo.', code: tok.revoked ? 'GOOGLE_REVOKED' : 'GOOGLE_UNAVAILABLE' });
      }
      const [{ data: requester }, { data: confirmer }] = await Promise.all([
        supabaseAdmin.from('profiles').select('full_name, email').eq('id', meeting.requested_by).maybeSingle(),
        supabaseAdmin.from('profiles').select('full_name, email').eq('id', req.userId).maybeSingle(),
      ]);
      // El admin no puede confirmar encima de algo que ya tiene en su calendario; si no se pudo leer, tampoco se confirma a ciegas.
      const busy = await busyBlocks({ accessToken: tok.accessToken, fromIso: meeting.proposed_at, toIso: new Date(Date.parse(meeting.proposed_at) + meeting.duration_min * 60000).toISOString() });
      if (!busy || slotConflicts(busy, meeting.proposed_at, meeting.duration_min)) {
        await release();
        return res.status(409).json(busy
          ? { error: 'Ya tienes algo en tu calendario a esa hora. Cancela esta petición y pide otro horario.', code: 'CALENDAR_BUSY' }
          : { error: 'No se pudo revisar tu calendario. Intenta de nuevo.', code: 'GOOGLE_UNAVAILABLE' });
      }
      const event = await createMeetEvent({ accessToken: tok.accessToken, id, summary: `Junta: ${meeting.topic}`, description: `Pedida por ${requester?.full_name || requester?.email || 'un usuario'} en Nebu Studio.`, startIso: meeting.proposed_at, durationMin: meeting.duration_min, attendeeEmail: requester?.email });
      if (!event.ok) {
        await release();
        return res.status(502).json({ error: 'Google no pudo crear la junta. Sigue pendiente; intenta de nuevo.', code: 'GOOGLE_EVENT_FAILED' });
      }
      // El evento ya existe: se anota YA (así el «liberar» de más abajo jamás suelta una junta con evento) y nada vuelve a «pendiente».
      await supabaseAdmin.from('crm_meetings').update({ meet_url: event.meetUrl, calendar_event_id: event.eventId }).eq('id', id);
      let mailSent = false;
      if (requester?.email) {
        const mail = confirmationEmail({ name: requester.full_name, topic: meeting.topic, proposedAt: meeting.proposed_at, durationMin: meeting.duration_min, meetUrl: event.meetUrl, confirmerName: confirmer?.full_name });
        mailSent = await sendGmail({ accessToken: tok.accessToken, to: requester.email, subject: mail.subject, html: mail.html });
        if (!mailSent) logCrm('[meetings] Gmail no envió la confirmación');
      }
      // Si quien la pidió conectó SU Google, la junta también aparece en su calendario (con el mismo enlace de Meet). Si falla, la junta sigue confirmada.
      let clientCalendar = false;
      if (meeting.requested_by !== req.userId) {
        const { data: rc } = await supabaseAdmin.from('google_connections').select('refresh_token_enc, status').eq('user_id', meeting.requested_by).maybeSingle();
        if (rc?.status === 'connected') {
          const ct = await accessTokenFor({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, refreshToken: decryptAES256(rc.refresh_token_enc) });
          if (ct.ok) clientCalendar = (await createPlainEvent({ accessToken: ct.accessToken, summary: `Junta: ${meeting.topic}`, description: `Videollamada: ${event.meetUrl}`, location: event.meetUrl, startIso: meeting.proposed_at, durationMin: meeting.duration_min })).ok;
          else if (ct.revoked) await supabaseAdmin.from('google_connections').update({ status: 'revoked' }).eq('user_id', meeting.requested_by);
        }
      }
      const { error: saveErr } = await supabaseAdmin.from('crm_meetings').update({ status: 'confirmed', meet_url: event.meetUrl, calendar_event_id: event.eventId, mail_sent: mailSent, confirmed_at: new Date().toISOString() }).eq('id', id);
      if (saveErr) logCrm('[meetings] el evento existe pero no se pudo guardar:', saveErr.message, event.eventId);
      await supabaseAdmin.from('notifications').insert({ user_id: meeting.requested_by, type: 'meeting_confirmed', title: 'Tu junta fue confirmada', body: meeting.topic, payload: { meeting_id: id }, read: false });
      res.json({ ok: true, meetUrl: event.meetUrl, mailSent, clientCalendar });
    } catch (err) {
      logCrm('[meetings] confirm error:', err?.message);
      // Si algo inesperado dejó la junta en «confirming» sin evento, se libera para poder reintentar.
      await supabaseAdmin.from('crm_meetings').update({ status: 'pending', confirmed_by: null }).eq('id', id).eq('status', 'confirming').is('calendar_event_id', null);
      res.status(500).json({ error: 'No se pudo confirmar la junta' });
    }
  });
  // Interruptor «el cliente puede conectar su Google» por proyecto (Conectores, bloque 3). Lo lee quien está en el grupo (o el admin); lo mueve el admin o un dev del grupo.
  async function groupAccess(userId, groupId) {
    const [{ data: p }, { data: m }] = await Promise.all([
      supabaseAdmin.from('profiles').select('role').eq('id', userId).maybeSingle(),
      supabaseAdmin.from('crm_group_members').select('group_id').eq('group_id', groupId).eq('profile_id', userId).maybeSingle(),
    ]);
    return { role: p?.role ?? null, isMember: !!m };
  }
  app.get('/api/crm/connectors/:groupId', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
    if (!MEETING_ID.test(req.params.groupId)) return res.status(400).json({ error: 'Proyecto inválido' });
    try {
      const { role, isMember } = await groupAccess(req.userId, req.params.groupId);
      if (role !== 'admin' && !isMember) return res.status(403).json({ error: 'Forbidden' });
      const { data } = await supabaseAdmin.from('crm_group_connectors').select('google_enabled').eq('group_id', req.params.groupId).maybeSingle();
      res.json({ googleEnabled: !!data?.google_enabled, canToggle: canToggleGoogle({ role, isMember }) });
    } catch (err) {
      logCrm('[connectors] read error:', err?.message);
      res.status(500).json({ error: 'No se pudo leer' });
    }
  });
  app.post('/api/crm/connectors/:groupId', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
    if (!MEETING_ID.test(req.params.groupId) || typeof req.body?.googleEnabled !== 'boolean') return res.status(400).json({ error: 'Datos inválidos' });
    try {
      const { role, isMember } = await groupAccess(req.userId, req.params.groupId);
      if (!canToggleGoogle({ role, isMember })) return res.status(403).json({ error: 'Forbidden' });
      const { data: before } = await supabaseAdmin.from('crm_group_connectors').select('google_enabled').eq('group_id', req.params.groupId).maybeSingle();
      const { error } = await supabaseAdmin.from('crm_group_connectors').upsert({ group_id: req.params.groupId, google_enabled: req.body.googleEnabled, updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: 'group_id' });
      if (error) throw error;
      // Al prenderlo por primera vez, el cliente del proyecto recibe el aviso. Si el aviso falla, el interruptor ya quedó.
      if (req.body.googleEnabled && !before?.google_enabled) {
        const { data: mem } = await supabaseAdmin.from('crm_group_members').select('profile_id').eq('group_id', req.params.groupId);
        const ids = (mem ?? []).map((x) => x.profile_id);
        const { data: clients } = ids.length ? await supabaseAdmin.from('profiles').select('id').in('id', ids).eq('role', 'cliente') : { data: [] };
        if (clients?.length) await supabaseAdmin.from('notifications').insert(clients.map((c) => ({ user_id: c.id, type: 'google_enabled', title: 'Ya puedes conectar tu Google', body: 'Entra a Mi proyecto y conéctalo para ver tus juntas en tu calendario.', payload: { open: '/portal' }, read: false })));
      }
      res.json({ ok: true, googleEnabled: req.body.googleEnabled });
    } catch (err) {
      logCrm('[connectors] toggle error:', err?.message);
      res.status(500).json({ error: 'No se pudo guardar' });
    }
  });

  // CRM Cobro con Stripe: admin o finanzas crean un cobro; el CLIENTE paga el suyo. Toda la lógica vive en server/crmCharges.js (probada con
  // base y Stripe simulados). El monto sale SIEMPRE de la base, nunca del navegador.
  app.post('/api/crm/charges', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    try {
      const out = await createCharge({ db: supabaseAdmin, userId: req.userId, input: req.body });
      res.status(out.status).json(out.body);
    } catch (err) {
      logCrm('[charges] create failed:', err);
      res.status(500).json({ error: 'No se pudo crear el cobro.' });
    }
  });

  app.post('/api/crm/charges/:paymentId/checkout', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    try {
      const out = await startCheckout({ db: supabaseAdmin, stripe: await getCrmStripe(), userId: req.userId, paymentId: req.params.paymentId, appUrl: appUrl() });
      res.status(out.status).json(out.body);
    } catch (err) {
      logCrm('[charges] checkout failed:', err);
      res.status(500).json({ error: 'No se pudo abrir el pago.' });
    }
  });

  // Propuesta del Plan NEBU (CRM, bloque A): el vendedor dueño del deal (o el admin) la envía al cliente. Los datos salen de la base; si
  // el correo no sale, el deal NO cambia de etapa. Lógica y pruebas en server/crmProposals.js. Llave de Resend propia del CRM.
  app.post('/api/crm/proposals/:dealId/send', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ ok: false, error: 'NO_DB', message: 'Base de datos no configurada.' });
    const resendKey = process.env.CRM_RESEND_API_KEY;
    if (!resendKey) return res.status(503).json({ ok: false, error: 'MAIL_NOT_CONFIGURED', message: 'El correo del CRM no está configurado.' });
    if (!/^[0-9a-f-]{36}$/i.test(req.params.dealId)) return res.status(400).json({ ok: false, error: 'BAD_ID', message: 'Deal inválido.' });
    const mail = async ({ to, subject, html, replyTo, attachments }) => {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.CRM_MAIL_FROM || 'Nebu Studio <noreply@nebustudio.com>', to: [to], subject, html, ...(replyTo ? { reply_to: [replyTo] } : {}), ...(attachments?.length ? { attachments } : {}) }),
      }).catch(() => null);
      if (!r?.ok) logCrm('[proposals] email failed, status:', r?.status);
      return !!r?.ok;
    };
    try {
      const out = await sendProposal({ db: supabaseAdmin, mail, userId: req.userId, dealId: req.params.dealId });
      res.status(out.status).json(out.body);
    } catch (err) {
      logCrm('[proposals] send failed:', err);
      res.status(500).json({ ok: false, error: 'ERROR', message: 'No se pudo enviar la propuesta.' });
    }
  });

  // PDF de la propuesta tal como saldría hoy, para verlo antes de enviar (CRM, bloque C). Mismo permiso que enviar; no cambia nada.
  app.post('/api/crm/proposals/:dealId/pdf', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ ok: false, error: 'NO_DB', message: 'Base de datos no configurada.' });
    if (!/^[0-9a-f-]{36}$/i.test(req.params.dealId)) return res.status(400).json({ ok: false, error: 'BAD_ID', message: 'Deal inválido.' });
    try {
      const out = await previewProposalPdf({ db: supabaseAdmin, userId: req.userId, dealId: req.params.dealId });
      if (!out.pdf) return res.status(out.status).json(out.body);
      res.status(200).set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${out.filename}"`, 'Cache-Control': 'no-store' }).send(out.pdf);
    } catch (err) {
      logCrm('[proposals] pdf preview failed:', err);
      res.status(500).json({ ok: false, error: 'ERROR', message: 'No se pudo armar el PDF.' });
    }
  });

  // Borrador del diagnóstico de la propuesta con IA (CRM, bloque B): lee el transcript GUARDADO y devuelve texto para que el vendedor lo revise.
  // No guarda nada ni toca precio/piezas. Lógica y pruebas en server/crmProposalDraft.js. Mismo modelo y llave que el Analista.
  app.post('/api/crm/proposals/:dealId/draft', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ ok: false, error: 'NO_DB', message: 'Base de datos no configurada.' });
    if (!ANTHROPIC_API_KEY) return res.status(503).json({ ok: false, error: 'AI_NOT_CONFIGURED', message: 'La IA no está configurada.' });
    if (!/^[0-9a-f-]{36}$/i.test(req.params.dealId)) return res.status(400).json({ ok: false, error: 'BAD_ID', message: 'Deal inválido.' });
    try {
      const out = await draftProposal({ db: supabaseAdmin, ai: anthropicAnalystAI(ANTHROPIC_API_KEY, { maxTokens: 2500 }), userId: req.userId, dealId: req.params.dealId });
      res.status(out.status).json(out.body);
    } catch (err) {
      logCrm('[proposal-draft] failed:', err);
      res.status(500).json({ ok: false, error: 'ERROR', message: 'No se pudo redactar el borrador.' });
    }
  });
}
