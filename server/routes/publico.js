// Rutas PÚBLICAS de los sitios publicados (sin sesión): formulario de contacto, disponibilidad, reservas y subidas. Van ANTES de requireAuth y con CORS abierto sin cookies.
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import crypto from 'crypto';
import express from 'express';
import { accessTokenFor, createMeetEvent, sendGmail } from '../googleConnector.js';
import { createLimiter, FORM_LIMITS, formRecipient, parseSubmission, sendFormMail, buildMail, cleanName, cleanCc } from '../formInbox.js';
import { SITE_LIMITS, busyBlocks, slotConflicts, parseAvailability, parseBooking, parseUpload, visitorBookingMail, bookingRow, formRow, BOOKING_HEADERS, FORM_HEADERS, createSheet, appendRow, createFolder, uploadFile } from '../googleSite.js';
import { clientIp } from '../clientIp.js';
import { parseVisit } from '../siteVisits.js';
import { mxDate, orderValues } from '../siteMail.js';

export function registerPublico(app, deps) {
  const { RESEND_API_KEY, decryptAES256, googleClientId, googleConfigured, logSitio, siteGoogleCandidates, supabaseAdmin, siteMail = { on: () => false }, siteSql, appUrl = () => '' } = deps;
  // CM2: el aviso al dueño lleva el logo de Nebu (public/logo.png) cuando Wyrd tiene dirección https.
  const nebuLogo = () => { const b = String(appUrl() || '').replace(/\/+$/, ''); return /^https:\/\//.test(b) ? `${b}/email-owl.png` : ''; };

  // Buzón de formularios de los sitios publicados (Bloque 3, destino «correo»). PÚBLICO a propósito: lo llama el navegador
  // de un visitante desde otro dominio (Vercel), sin sesión; por eso va ANTES de requireAuth y con CORS abierto sin cookies.
  // Defensas: campo trampa, tope por sitio y por IP, el destino sólo sale de la base (nunca del cuerpo) y el sitio nunca
  // recibe ok si el correo no salió. Llave de Wyrd (RESEND_API_KEY), separada de la del CRM.
  const formSiteLimit = createLimiter(FORM_LIMITS.perSiteHour);

  const formIpLimit = createLimiter(FORM_LIMITS.perIpHour);

  app.options('/api/public/form/:projectId', (req, res) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }).sendStatus(204);
  });

  app.post('/api/public/form/:projectId', async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    const { projectId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
    const parsed = parseSubmission(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    if (parsed.trap) return res.json({ ok: true }); // bot: parece éxito, no se envía nada
    if (!supabaseAdmin) return res.status(503).json({ error: 'Form email is not configured' });
    const ip = clientIp(req);
    if (!formSiteLimit(projectId) || !formIpLimit(`${projectId}|${ip}`)) return res.status(429).json({ error: 'Too many submissions. Try again later.' });
    const [{ data: dest, error: destErr }, { data: project }] = await Promise.all([
      // `*`: la columna `cc` (CM2) puede no existir aún si la migración no se ha aplicado; así el formulario sigue igual.
      supabaseAdmin.from('forge_form_destinations').select('*').eq('project_id', projectId).maybeSingle(),
      supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle(),
    ]);
    if (destErr) { logSitio('[form] destination read error:', destErr.message); return res.status(500).json({ error: 'Could not send' }); }
    const logo = nebuLogo();
    const extra = (main) => [main, ...(cleanCc(dest?.cc, main) ?? [])];   // destino + hasta 2 correos más
    // Bloque 4: si el dueño del sitio conectó su Google (y su equipo lo prendió), el correo sale de SU Gmail y la respuesta queda en su hoja.
    const g = await siteGoogleFor(projectId);
    if (g.ok) {
      const mail = buildMail({ siteName: project?.name, fields: parsed.fields, logo });
      const gTo = formRecipient(dest?.email, g);
      const gSent = gTo && await sendGmail({ accessToken: g.accessToken, to: extra(gTo).join(', '), subject: mail.subject, html: mail.html, replyTo: parsed.replyTo });
      if (gSent) {
        saveRow(g, projectId, 'forms_sheet_id', `Formulario · ${cleanName(project?.name)}`, FORM_HEADERS, formRow(parsed.fields));
        ackForm(projectId, project, parsed, g, dest?.email);
        return res.json({ ok: true });
      }
      logSitio(`[form] ${projectId} · Gmail no aceptó el correo, se usa Resend`);
    }
    if (!g.ok) logSitio(`[form] ${projectId} · sin Google utilizable (no hay conexión viva o no dio permiso), se usa Resend`);
    if (!RESEND_API_KEY) return res.status(503).json({ error: 'Form email is not configured' });
    const to = formRecipient(dest?.email, g);   // sin destino guardado, el de la cuenta de Google conectada (aunque su Gmail no haya aceptado el envío)
    if (!to) return res.status(404).json({ error: 'This form has no destination yet' });
    const sent = await sendFormMail({ resendKey: RESEND_API_KEY, to: extra(to), siteName: project?.name, fields: parsed.fields, replyTo: parsed.replyTo, logo });
    if (!sent) { logSitio(`[form] ${projectId} · Resend no aceptó el correo`); return res.status(502).json({ error: 'Could not send' }); }
    ackForm(projectId, project, parsed, g, to);
    res.json({ ok: true });
  });

  // WNN2: acuse al visitante, solo si el dueño lo encendió (siteMail lo revisa) y el formulario trae un correo válido.
  // Mejor esfuerzo, después de responder: el mensaje al dueño ya salió. «Responder» del acuse va al dueño.
  function ackForm(projectId, project, parsed, g, ownerEmail) {
    if (!siteMail.on() || !parsed.replyTo) return;
    const nombre = parsed.fields.find((f) => /nombre|name/i.test(f.label))?.value ?? '';
    const resumen = parsed.fields.filter((f) => f.value !== parsed.replyTo).map((f) => `${f.label}: ${f.value}`).join('\n').slice(0, 1500);
    siteMail.send({ projectId, event: 'form_ack', to: parsed.replyTo, google: g, replyTo: ownerEmail, values: { nombre, negocio: project?.name, fecha: mxDate(Date.now()), resumen } })
      .catch((err) => logSitio('[correo-sitio] acuse falló:', err?.message));
  }

  async function siteGoogleFor(projectId) {
    try {
      if (!googleConfigured()) return { ok: false };
      const owners = await siteGoogleCandidates(projectId);
      for (const owner of owners) {
        const { data: conn } = await supabaseAdmin.from('google_connections').select('email, refresh_token_enc, status').eq('user_id', owner.id).maybeSingle();
        if (conn?.status !== 'connected') continue;
        const tok = await accessTokenFor({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, refreshToken: decryptAES256(conn.refresh_token_enc) });
        if (tok.ok) return { ok: true, accessToken: tok.accessToken, ownerEmail: conn.email, ownerName: owner.full_name };
        if (tok.revoked) await supabaseAdmin.from('google_connections').update({ status: 'revoked' }).eq('user_id', owner.id);
      }
      return { ok: false };
    } catch (err) {
      logSitio('[site-google] resolve error:', err?.message);
      return { ok: false };
    }
  }

  // La hoja/carpeta se crea la primera vez; dos envíos a la vez comparten la misma creación (shortcut: un solo servidor; con varios, subir a un candado en la tabla).
  const siteGoogleCreating = new Map();

  async function siteGoogleId(g, projectId, column, make) {
    const { data: row } = await supabaseAdmin.from('forge_site_google').select(column).eq('project_id', projectId).maybeSingle();
    if (row?.[column]) return row[column];
    const key = `${projectId}|${column}`;
    if (!siteGoogleCreating.has(key)) {
      siteGoogleCreating.set(key, (async () => {
        const id = await make();
        if (id) await supabaseAdmin.from('forge_site_google').upsert({ project_id: projectId, [column]: id }, { onConflict: 'project_id' });
        return id;
      })().finally(() => siteGoogleCreating.delete(key)));
    }
    return siteGoogleCreating.get(key);
  }

  /** Mejor esfuerzo: si la hoja falla, el correo ya salió y el visitante no se entera. */
  function saveRow(g, projectId, column, title, headers, row) {
    siteGoogleId(g, projectId, column, () => createSheet({ accessToken: g.accessToken, title, headers }))
      .then((sheetId) => sheetId && appendRow({ accessToken: g.accessToken, spreadsheetId: sheetId, row }))
      .catch((err) => logSitio('[site-google] sheet error:', err?.message));
  }

  const siteBookingSite = createLimiter(SITE_LIMITS.bookingSiteHour);

  const siteBookingIp = createLimiter(SITE_LIMITS.bookingIpHour);

  const siteMailRecipient = createLimiter(SITE_LIMITS.mailPerRecipientHour);

  const siteUploadSite = createLimiter(SITE_LIMITS.uploadSiteHour);

  const siteUploadIp = createLimiter(SITE_LIMITS.uploadIpHour);

  // clientIp: ver server/clientIp.js (TRUSTED_PROXY_HOPS).
  const siteAvailSite = createLimiter(SITE_LIMITS.availSiteHour);

  const siteAvailIp = createLimiter(SITE_LIMITS.availIpHour);

  // Sólo devuelve ratos ocupados (sin títulos ni asistentes): el sitio los usa para apagar esas horas.
  app.post('/api/public/site/:projectId/availability', async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    const { projectId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
    const parsed = parseAvailability(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    if (!siteAvailSite(projectId) || !siteAvailIp(`${projectId}|${clientIp(req)}`)) return res.status(429).json({ error: 'Too many requests. Try again later.' });
    const g = await siteGoogleFor(projectId);
    if (!g.ok) return res.status(503).json({ error: 'Scheduling is not set up yet', code: 'NOT_CONFIGURED' });
    const busy = await busyBlocks({ accessToken: g.accessToken, fromIso: parsed.fromIso, toIso: parsed.toIso });
    if (!busy) return res.status(502).json({ error: 'Could not read the calendar' });
    res.json({ busy });
  });

  app.post('/api/public/site/:projectId/booking', async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    const { projectId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
    const parsed = parseBooking(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    if (parsed.trap) return res.json({ ok: true });
    if (!siteBookingSite(projectId) || !siteBookingIp(`${projectId}|${clientIp(req)}`) || !siteMailRecipient(`${projectId}|${parsed.email.toLowerCase()}`)) return res.status(429).json({ error: 'Too many requests. Try again later.' });
    const g = await siteGoogleFor(projectId);
    if (!g.ok) return res.status(503).json({ error: 'Scheduling is not set up yet', code: 'NOT_CONFIGURED' });
    const { data: project } = await supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle();
    // shortcut: revisar y crear no son atómicos; dos visitantes en el mismo segundo podrían chocar. Subir a un candado si pasa.
    const busy = await busyBlocks({ accessToken: g.accessToken, fromIso: parsed.startIso, toIso: new Date(Date.parse(parsed.startIso) + parsed.durationMin * 60000).toISOString() });
    if (!busy) return res.status(502).json({ error: 'Could not check the calendar' });
    if (slotConflicts(busy, parsed.startIso, parsed.durationMin)) return res.status(409).json({ error: 'That time is no longer available', code: 'SLOT_BUSY' });
    const event = await createMeetEvent({ accessToken: g.accessToken, id: crypto.randomUUID().replace(/-/g, ''), summary: `Llamada: ${parsed.name}`, description: parsed.topic || 'Agendada desde tu sitio.', startIso: parsed.startIso, durationMin: parsed.durationMin, attendeeEmail: parsed.email });
    if (!event.ok) return res.status(502).json({ error: 'Could not schedule' });
    // WNN2: con la bandera y una plantilla guardada sale esa (mismo Gmail, botón fijo de Meet); si no, el texto de antes.
    const tpl = siteMail.on() ? await siteMail.get(projectId, 'booking_confirmed').catch(() => null) : null;
    let mailSent;
    if (tpl) {
      const values = { nombre: parsed.name, negocio: project?.name, fecha: mxDate(parsed.startIso), resumen: `Duración: ${parsed.durationMin} min` };
      mailSent = (await siteMail.send({ projectId, event: 'booking_confirmed', to: parsed.email, google: g, template: tpl, values, link: event.meetUrl ? { label: 'Entrar a Google Meet', url: event.meetUrl } : null })).sent;
    } else {
      const mail = visitorBookingMail({ siteName: project?.name, ownerName: g.ownerName, name: parsed.name, startIso: parsed.startIso, durationMin: parsed.durationMin, meetUrl: event.meetUrl });
      mailSent = await sendGmail({ accessToken: g.accessToken, to: parsed.email, subject: mail.subject, html: mail.html });
    }
    saveRow(g, projectId, 'bookings_sheet_id', `Llamadas · ${cleanName(project?.name)}`, BOOKING_HEADERS, bookingRow({ ...parsed, meetUrl: event.meetUrl }));
    res.json({ ok: true, meetUrl: event.meetUrl, mailSent });
  });

  app.post('/api/public/site/:projectId/upload', async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    const { projectId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
    if (typeof req.body?.website === 'string' && req.body.website.trim()) return res.json({ ok: true });
    const parsed = parseUpload(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    if (!siteUploadSite(projectId) || !siteUploadIp(`${projectId}|${clientIp(req)}`)) return res.status(429).json({ error: 'Too many uploads. Try again later.' });
    const g = await siteGoogleFor(projectId);
    if (!g.ok) return res.status(503).json({ error: 'Uploads are not set up yet', code: 'NOT_CONFIGURED' });
    const { data: project } = await supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle();
    const folderId = await siteGoogleId(g, projectId, 'folder_id', () => createFolder({ accessToken: g.accessToken, name: `Archivos · ${cleanName(project?.name)}` }));
    if (!folderId) return res.status(502).json({ error: 'Could not save' });
    const ok = await uploadFile({ accessToken: g.accessToken, folderId, name: `archivo-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}.${parsed.ext}`, mime: parsed.mime, bytes: parsed.bytes });
    if (!ok) return res.status(502).json({ error: 'Could not save' });
    res.json({ ok: true });
  });

  // WNN2: la función de cobro del sitio avisa que un pedido pasó a pagado. Solo trae el número de pedido: Wyrd relee el pedido en la
  // base DEL SITIO (estado, total, correo) y manda un correo por pedido. Nada del cuerpo llega al correo ni elige destinatario.
  const paidSite = createLimiter(120);
  const paidSeen = new Set();   // shortcut: en memoria; tras reiniciar, la ventana de 30 min del pagado_at evita reenvíos viejos
  app.post('/api/public/site/:projectId/order-paid', async (req, res) => {
    const { projectId } = req.params;
    const orderId = req.body?.order_id;
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID.test(projectId) || typeof orderId !== 'string' || !UUID.test(orderId)) return res.status(400).json({ error: 'Invalid order' });
    if (!siteMail.on() || !siteSql) return res.status(404).json({ error: 'Not enabled' });
    if (!paidSite(projectId)) return res.status(429).json({ error: 'Too many requests' });
    const key = `${projectId}|${orderId.toLowerCase()}`;
    if (paidSeen.has(key)) return res.json({ ok: true });
    let order;
    try {
      // orderId ya pasó el patrón de uuid: no trae comillas ni nada más que hex y guiones.
      const out = await siteSql(projectId, `select o.id, o.total, o.moneda, o.items, o.estado, o.pagado_at, coalesce(o.correo, u.email) as email, coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '') as nombre from public.wyrd_pedidos o left join auth.users u on u.id = o.user_id where o.id = '${orderId.toLowerCase()}'`);
      if (out?.error || out?.notProvisioned) throw new Error(out?.error?.message ?? 'sin base');
      order = out?.data?.[0];
    } catch (err) { logSitio(`[correo-sitio] ${projectId} · pedido no legible:`, err?.message); return res.status(502).json({ error: 'Could not read the order' }); }
    if (!order || order.estado !== 'pagado' || !order.pagado_at || Date.now() - Date.parse(order.pagado_at) > 30 * 60_000) return res.status(409).json({ error: 'Order is not newly paid' });
    paidSeen.add(key);
    if (paidSeen.size > 20000) paidSeen.clear();
    const [{ data: project }, { data: dest }, g] = await Promise.all([
      supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle(),
      supabaseAdmin.from('forge_form_destinations').select('email').eq('project_id', projectId).maybeSingle(),
      siteGoogleFor(projectId),
    ]);
    const r = await siteMail.send({ projectId, event: 'order_paid', to: order.email, google: g, replyTo: dest?.email ?? (g.ok ? g.ownerEmail : null), values: { ...orderValues(order), nombre: order.nombre, negocio: project?.name } });
    res.json({ ok: true, sent: r.sent });
  });

  // B7a: contador de visitas de los sitios importados publicados (server/siteVisits.js). Llega por sendBeacon como texto; la IP solo
  // vive en el tope en memoria, nunca en la base. La función de la base solo cuenta proyectos importados con «Contar visitas» encendido.
  const visitSite = createLimiter(20000);
  const visitIp = createLimiter(60);
  app.post('/api/public/site/:projectId/visit', express.text({ type: () => true, limit: '2kb' }), async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    const { projectId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).end();
    const v = parseVisit(req.body, req.get('user-agent'));
    if (!v) return res.status(204).end();   // robot o aviso mal formado: no se cuenta
    if (!visitSite(projectId) || !visitIp(`${projectId}|${clientIp(req)}`)) return res.status(429).end();
    if (!supabaseAdmin) return res.status(503).end();
    const { data, error } = await supabaseAdmin.rpc('forge_count_visit', { p_project: projectId, p_path: v.path, p_source: v.source, p_device: v.device, p_new: v.isNew });
    if (error) { logSitio('[visit] error:', error.message); return res.status(500).end(); }
    res.status(data === true ? 204 : 404).end();
  });
  return { siteGoogleFor };
}
