// Correo de los sitios (Resend): cuentas, plantillas, dominio, pruebas y envío. Rutas de Wyrd (requieren sesión).
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import { grantCovering } from '../domainGrants.js';
import { emailDomainStates, prepareEmailDomain, checkEmailDomain } from '../domainEmail.js';
import { emailLogoUrl } from '../emailLogo.js';
import { setupAccountEmail, accountEmailStatus, readAccountTemplates, writeAccountTemplate, sendAccountTest, accountKeyCreatedAt } from '../accountEmail.js';
import { readAccountsState } from '../staticAuth.js';
import { ASSET_BUCKET } from '../assets.js';
import { PAY_FN_PATH } from '../sitePay.js';
import { buildMail } from '../formInbox.js';
import { nebuLogoUrl } from '../nebuMail.js';
import { MAIL_DEFAULTS, MAIL_EVENTS, sampleFor, validateMailTemplate } from '../../src/utils/siteMailTemplate.js';

export function registerCorreo(app, deps) {
  const { CLOUDFLARE_API_KEY, RESEND_API_KEY, SUPABASE_MANAGEMENT_TOKEN, requireProjectOwnership, supabaseAdmin, siteMail = { on: () => false }, siteLook = async () => ({}), siteGoogleFor = async () => ({ ok: false }), ensurePayNotify = async () => false } = deps;

  // El logo va en PNG (Outlook de escritorio no muestra WebP): si es un WebP del almacén del proyecto se crea la copia PNG.
  async function pngLogo(projectId, logo) {
    const store = supabaseAdmin.storage.from(ASSET_BUCKET);
    return emailLogoUrl({
      logo: String(logo), projectId, publicBase: store.getPublicUrl('x').data.publicUrl.replace(/x$/, ''),
      upload: async (path, png) => {
        const { error } = await store.upload(path, png, { contentType: 'image/png', upsert: true, cacheControl: '31536000' });
        if (error) throw new Error(error.message);
        return store.getPublicUrl(path).data.publicUrl;
      },
    });
  }

  // Correos de cuenta (confirmar, recuperar) por Resend, llave POR proyecto (server/accountEmail.js, E1a 2026-10-25).
  // Dominio: el que el dueño ya verificó en el panel Correo; si no, el de Nebu. Nada se guarda en Wyrd: el estado se lee de Auth.
  async function accountEmailContext(projectId) {
    const [{ data: project }, { data: manifestRow }, { data: doms }, { data: grants }] = await Promise.all([
      supabaseAdmin.from('forge_projects').select('name, supabase_project_ref, kind').eq('id', projectId).single(),
      supabaseAdmin.from('forge_files').select('content').eq('project_id', projectId).eq('path', 'src/modules/manifest.json').maybeSingle(),
      supabaseAdmin.from('forge_domains').select('domain, status').eq('project_id', projectId).eq('status', 'active'),
      supabaseAdmin.from('forge_domain_grants').select('domain, zone_id').eq('project_id', projectId),
    ]);
    let accounts = null;
    try { accounts = JSON.parse(manifestRow?.content ?? '').modules?.accounts ?? null; } catch { /* sin manifiesto */ }
    // Sitio importado (sin manifiesto): «tiene cuentas» se lee del Auth del sitio (D3).
    if (!accounts && project?.kind === 'static' && project.supabase_project_ref && SUPABASE_MANAGEMENT_TOKEN) {
      accounts = (await readAccountsState(project.supabase_project_ref, SUPABASE_MANAGEMENT_TOKEN).catch(() => null))?.enabled || null;
    }
    // Dominios desde los que se puede enviar (F3): la ZONA de cada dominio propio ya conectado y activo en este proyecto.
    const zones = (grants ?? []).filter((g) => g.zone_id && (doms ?? []).some((d) => grantCovering([g], d.domain))).map((g) => ({ name: g.domain, id: g.zone_id }));
    return {
      ref: project?.supabase_project_ref ?? null,
      siteName: project?.name ?? '',
      zones,
      hasAccounts: Boolean(accounts),
    };
  }

  app.get('/api/projects/:projectId/email/account-status', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Email not configured' });
    const ctx = await accountEmailContext(projectId);
    if (!ctx.ref || !ctx.hasAccounts) return res.json({ state: 'none' });
    try {
      const { active, sender } = await accountEmailStatus({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN });
      // domain = desde el que sale hoy; candidates = dominios propios ya conectados con su estado en Resend (none|pending|failed|verified);
      // verifiedDomain = uno verificado que no es el actual (se ofrece «Usar este dominio»).
      const keyCreated = active && RESEND_API_KEY ? await accountKeyCreatedAt({ ref: ctx.ref, resendKey: RESEND_API_KEY }) : null;
      let candidates = [];
      if (RESEND_API_KEY && ctx.zones.length) {
        try {
          const states = await emailDomainStates({ resendKey: RESEND_API_KEY, names: ctx.zones.map((z) => z.name) });
          candidates = ctx.zones.map((z) => ({ domain: z.name, state: states[z.name] ?? 'none' }));
        } catch (e) { console.warn(`[correo] ${projectId} · no se pudo leer Resend:`, e?.message ?? e); }
      }
      const domain = sender?.split('@')[1] ?? null;
      res.json({ state: active ? 'active' : 'inactive', sender, domain, candidates, verifiedDomain: candidates.find((c) => c.state === 'verified' && c.domain !== domain)?.domain ?? null, keyCreated });
    } catch (err) {
      console.warn(`[correo] ${projectId} · no se pudo leer el estado:`, err?.message ?? err);
      res.json({ state: 'unknown' });
    }
  });

  app.get('/api/projects/:projectId/email/account-templates', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
    const ctx = await accountEmailContext(projectId);
    if (!ctx.ref || !ctx.hasAccounts) return res.status(409).json({ error: 'no accounts', code: 'NO_ACCOUNTS' });
    try {
      const texts = await readAccountTemplates({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN });
      res.json(texts);
    } catch (err) {
      console.warn(`[correo] ${projectId} · no se pudieron leer los textos:`, err?.message ?? err);
      res.status(502).json({ error: 'No se pudieron leer los textos', code: 'READ_FAILED' });
    }
  });

  app.put('/api/projects/:projectId/email/account-templates', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
    const ctx = await accountEmailContext(projectId);
    if (!ctx.ref || !ctx.hasAccounts) return res.status(409).json({ error: 'no accounts', code: 'NO_ACCOUNTS' });
    const { kind, subject, html } = req.body ?? {};
    let design = req.body?.design;
    try {
      if (design?.logo) design = { ...design, logo: await pngLogo(projectId, design.logo) };
      const r = await writeAccountTemplate({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN, kind, subject, html, design, siteName: ctx.siteName });
      console.log(`[correo] ${projectId} · texto «${kind}» guardado${r.unexpected.length ? ` · cambiaron sin escribirse: ${r.unexpected.join(', ')}` : ''}`);
      res.json({ ok: true });
    } catch (err) {
      if (err?.code) return res.status(400).json({ error: 'Texto no válido', code: String(err.code).toUpperCase() });
      console.warn(`[correo] ${projectId} · no se pudo guardar el texto:`, err?.message ?? err);
      res.status(502).json({ error: 'No se pudo guardar el texto', code: 'SAVE_FAILED' });
    }
  });

  // «Enviarme una prueba»: espera (tope ~60 s) a que Auth muestre el remitente de Resend; si no, lo dice y no manda nada.
  app.post('/api/projects/:projectId/email/account-test', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN || !RESEND_API_KEY) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
    const to = req.user?.email;
    if (!to) return res.status(400).json({ error: 'no email on session', code: 'NO_EMAIL' });
    const ctx = await accountEmailContext(projectId);
    if (!ctx.ref || !ctx.hasAccounts) return res.status(409).json({ error: 'no accounts', code: 'NO_ACCOUNTS' });
    try {
      const current = await accountEmailStatus({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN });
      const r = await sendAccountTest({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN, resendKey: RESEND_API_KEY, to, kind: req.body?.kind === 'recovery' ? 'recovery' : 'confirmation', siteName: ctx.siteName, domain: current.sender?.split('@')[1] });
      console.log(`[correo] ${projectId} · prueba ${r.sent ? 'enviada' : 'NO enviada (Auth aún no coincide)'}`);
      res.json(r);
    } catch (err) {
      console.warn(`[correo] ${projectId} · falló la prueba:`, err?.message ?? err);
      res.status(502).json({ error: 'No se pudo enviar la prueba', code: 'TEST_FAILED' });
    }
  });

  // F3: preparar un dominio propio para enviar (Resend + registros en Cloudflare) y revisar si ya verificó.
  app.post('/api/projects/:projectId/email/domain/:action(prepare|check)', async (req, res) => {
    const { projectId, action } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !RESEND_API_KEY || !CLOUDFLARE_API_KEY) return res.status(503).json({ error: 'Email domain not configured', code: 'UNAVAILABLE' });
    const ctx = await accountEmailContext(projectId);
    const zone = ctx.zones.find((z) => z.name === req.body?.domain);
    if (!zone) return res.status(403).json({ error: 'Ese dominio no está conectado y activo en este proyecto.', code: 'NOT_CONNECTED' });
    try {
      if (action === 'check') return res.json(await checkEmailDomain({ resendKey: RESEND_API_KEY, name: zone.name }));
      const r = await prepareEmailDomain({ resendKey: RESEND_API_KEY, cfToken: CLOUDFLARE_API_KEY, zone });
      console.log(`[correo] ${projectId} · dominio ${zone.name} preparado (${r.state}, ${r.wrote} registros escritos)`);
      res.json(r);
    } catch (err) {
      if (err?.code === 'DNS_CONFLICT') return res.status(409).json({ error: 'El dominio ya tiene registros DNS que chocan con los del correo. Quítalos y vuelve a intentar.', code: 'DNS_CONFLICT', conflicts: err.conflicts ?? [] });
      console.warn(`[correo] ${projectId} · falló ${action} del dominio ${zone.name}:`, err?.message ?? err);
      res.status(502).json({ error: 'No se pudo preparar el dominio de correo', code: err?.code ?? 'DOMAIN_FAILED', detail: err?.detail ?? null });
    }
  });

  app.post('/api/projects/:projectId/email/account-setup', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN || !RESEND_API_KEY) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
    const ctx = await accountEmailContext(projectId);
    if (!ctx.ref) return res.status(409).json({ error: 'project has no database', code: 'NO_SERVER' });
    if (!ctx.hasAccounts) return res.status(409).json({ error: 'project has no accounts module', code: 'NO_ACCOUNTS' });
    try {
      // Dominio de envío: el pedido (debe ser una zona propia ya VERIFICADA en Resend); si no se pide, el que ya está en uso; si no, el de Nebu.
      let domain;
      const asked = typeof req.body?.domain === 'string' ? req.body.domain : null;
      if (asked) {
        const zone = ctx.zones.find((z) => z.name === asked);
        const state = zone ? (await emailDomainStates({ resendKey: RESEND_API_KEY, names: [asked] }))[asked] : null;
        if (state !== 'verified') return res.status(409).json({ error: 'Ese dominio aún no está verificado para enviar correos', code: 'DOMAIN_NOT_VERIFIED' });
        domain = asked;
      } else {
        domain = (await accountEmailStatus({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN }).catch(() => ({ sender: null }))).sender?.split('@')[1] || undefined;
      }
      const r = await setupAccountEmail({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN, resendKey: RESEND_API_KEY, siteName: ctx.siteName, domain, logoBase: process.env.APP_URL });
      console.log(`[correo] ${projectId} · llave del proyecto creada · SMTP y plantillas configurados · tope ${r.rateLimit ? 'fijado' : 'NO se pudo fijar'}${r.unexpected.length ? ` · cambiaron sin escribirse: ${r.unexpected.join(', ')}` : ''}`);
      res.json({ ok: true, rateLimit: r.rateLimit });
    } catch (err) {
      console.warn(`[correo] ${projectId} · no se activaron los correos de cuenta:`, err?.message ?? err);
      res.status(502).json({ error: 'No se activaron los correos de cuenta', code: 'SETUP_FAILED' });
    }
  });

  // ---------------------------------------------------------------------------
  // Phase 6: Email service management (Resend)
  // ---------------------------------------------------------------------------
  
  app.post('/api/email/setup/:projectId', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const { sendingDomain } = req.body;
  
    if (!RESEND_API_KEY) return res.status(503).json({ error: 'Email service not configured' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  
    try {
      const response = await fetch('https://api.resend.com/domains', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: sendingDomain }),
      });
  
      const data = await response.json();
      if (!response.ok) {
        return res.status(502).json({ error: data.message || 'Failed to setup sending domain' });
      }
  
      const { id: resendDomainId, records: dnsRecords } = data;
  
      await supabaseAdmin.from('forge_email_configs').upsert(
        {
          project_id: projectId,
          sending_domain: sendingDomain,
          resend_domain_id: resendDomainId,
          dns_records: dnsRecords,
          status: 'pending',
        },
        { onConflict: 'project_id' }
      );
  
      res.json({ dnsRecords, status: 'pending' });
    } catch (err) {
      console.error('[Email Setup] Error:', err);
      res.status(500).json({ error: 'Email setup failed' });
    }
  });

  app.get('/api/email/:projectId/status', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  
    const { data: config } = await supabaseAdmin
      .from('forge_email_configs')
      .select('*')
      .eq('project_id', projectId)
      .single();
  
    if (!config) return res.json({ status: null, dnsRecords: [] });
  
    if (config.status === 'pending' && RESEND_API_KEY) {
      try {
        const response = await fetch(`https://api.resend.com/domains/${config.resend_domain_id}`, {
          headers: { Authorization: `Bearer ${RESEND_API_KEY}` },
        });
        const data = await response.json();
        if (data.status === 'verified') {
          await supabaseAdmin
            .from('forge_email_configs')
            .update({ status: 'verified', verified_at: new Date().toISOString() })
            .eq('project_id', projectId);
          return res.json({ status: 'verified', dnsRecords: config.dns_records });
        }
      } catch {
        // keep pending
      }
    }
  
    res.json({ status: config.status, dnsRecords: config.dns_records });
  });

  app.post('/api/email/:projectId/send', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const { to, templateName, variables } = req.body;
  
    if (!RESEND_API_KEY) return res.status(503).json({ error: 'Email service not configured' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  
    const { data: config } = await supabaseAdmin
      .from('forge_email_configs')
      .select('sending_domain')
      .eq('project_id', projectId)
      .single();
  
    const { data: template } = await supabaseAdmin
      .from('forge_email_templates')
      .select('subject, html_body')
      .eq('project_id', projectId)
      .eq('name', templateName)
      .single();
  
    if (!template) return res.status(404).json({ error: 'Template not found' });
  
    // Replace {{variable}} placeholders
    let subject = template.subject;
    let htmlBody = template.html_body;
    for (const [key, value] of Object.entries(variables || {})) {
      const re = new RegExp(`{{${key}}}`, 'g');
      subject = subject.replace(re, value);
      htmlBody = htmlBody.replace(re, value);
    }
  
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `noreply@${config?.sending_domain || 'mail.nebu.app'}`,
          to,
          subject,
          html: htmlBody,
        }),
      });
      const data = await response.json();
      res.json({ id: data.id, status: response.ok ? 'sent' : 'failed' });
    } catch (err) {
      console.error('[Email Send] Error:', err);
      res.status(500).json({ error: 'Failed to send email' });
    }
  });

  // Email templates CRUD
  app.get('/api/email/:projectId/templates', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.json([]);
    const { data } = await supabaseAdmin
      .from('forge_email_templates')
      .select('*')
      .eq('project_id', projectId)
      .order('name');
    res.json(data ?? []);
  });

  app.post('/api/email/:projectId/templates', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const { name, subject, html_body } = req.body;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { data, error } = await supabaseAdmin
      .from('forge_email_templates')
      .insert({ project_id: projectId, name, subject, html_body })
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
  });

  app.put('/api/email/:projectId/templates/:templateId', async (req, res) => {
    const { projectId, templateId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const { name, subject, html_body } = req.body;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { data, error } = await supabaseAdmin
      .from('forge_email_templates')
      .update({ name, subject, html_body })
      .eq('id', templateId)
      .eq('project_id', projectId)
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
  });

  app.delete('/api/email/:projectId/templates/:templateId', async (req, res) => {
    const { projectId, templateId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    await supabaseAdmin
      .from('forge_email_templates')
      .delete()
      .eq('id', templateId)
      .eq('project_id', projectId);
    res.status(204).send();
  });

  // WNN2: correos al comprador (pedido pagado, acuse de formulario, cita). Asunto y cuerpo en texto plano con variables de una lista
  // cerrada; el marco y el pie los pone Wyrd (src/utils/siteMailTemplate.js). Apagado salvo SITE_MAIL_EVENTS_ENABLED=1.
  app.get('/api/projects/:projectId/site-mail', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!siteMail.on()) return res.json({ on: false });
    try {
      const files = () => supabaseAdmin.from('forge_files').select('path', { count: 'exact', head: true }).eq('project_id', projectId);
      const [rows, { data: project }, pay, form, booking, shop] = await Promise.all([
        siteMail.list(projectId),
        supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle(),
        files().eq('path', PAY_FN_PATH),
        files().ilike('content', '%/api/public/form/%'),
        files().ilike('content', '%/api/public/site/%/booking%'),
        supabaseAdmin.from('forge_shop_settings').select('mp_token_enc, stripe_key_enc').eq('project_id', projectId).maybeSingle(),   // BX3c/TG1: Wyrd cobra (Mercado Pago o Stripe)
      ]);
      // Qué usa el sitio hoy (por sus archivos): Ajustes resalta solo esos correos. Si una cuenta falla, se muestra como usado.
      const uses = { order_paid: pay.count !== 0 || Boolean(shop.data?.mp_token_enc || shop.data?.stripe_key_enc), form_ack: form.count !== 0, booking_confirmed: booking.count !== 0 };
      // Vista previa: la letra y el ícono del sitio (diseño C) y el aviso que le llega al dueño (diseño A, solo lectura).
      const look = await siteLook(projectId).catch((e) => { console.warn(`[correo-sitio] ${projectId} · estilo del sitio no legible:`, e?.message ?? e); return {}; });
      const owner = buildMail({ siteName: project?.name, logo: nebuLogoUrl(), fields: [{ label: 'Nombre', value: 'Ana' }, { label: 'Correo', value: 'ana@ejemplo.com' }, { label: 'Mensaje', value: 'Hola, quiero más información.' }] });
      res.json({ on: true, negocio: project?.name ?? '', look, ownerPreview: { subject: owner.subject, html: owner.html }, defaults: MAIL_DEFAULTS, sample: Object.fromEntries(MAIL_EVENTS.map((e) => [e, sampleFor(e)])), uses, templates: Object.fromEntries(MAIL_EVENTS.map((e) => [e, rows.find((r) => r.event === e) ?? null])) });
    } catch (err) {
      console.warn(`[correo-sitio] ${projectId} · plantillas no legibles:`, err?.message ?? err);
      res.status(502).json({ error: 'No se pudieron leer las plantillas', code: 'READ_FAILED' });
    }
  });

  /** Valida el cuerpo de la pantalla y deja el logo en PNG. → { template } | { status, json } */
  async function templateFrom(projectId, event, body) {
    const v = validateMailTemplate({ ...(body ?? {}), event });
    if (v.error) return { status: 400, json: { error: 'Texto no válido', code: v.error.toUpperCase(), detail: v.detail } };
    try { return { template: { ...v.template, logo: v.template.logo ? await pngLogo(projectId, v.template.logo) : '' } }; }
    catch { return { status: 400, json: { error: 'No se pudo preparar el logo', code: 'LOGO_CONVERT' } }; }
  }

  app.put('/api/projects/:projectId/site-mail/:event', async (req, res) => {
    const { projectId, event } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!siteMail.on()) return res.status(404).json({ error: 'Not enabled', code: 'OFF' });
    const t = await templateFrom(projectId, event, req.body);
    if (!t.template) return res.status(t.status).json(t.json);
    try {
      await siteMail.save(projectId, t.template);
      // Un sitio que ya cobraba antes de WNN2 necesita la función de cobro con el aviso de pagado.
      let payUpdated = false;
      if (event === 'order_paid') payUpdated = await ensurePayNotify(projectId).catch((e) => { console.warn(`[correo-sitio] ${projectId} · no se actualizó la función de cobro:`, e?.message ?? e); return false; });
      console.log(`[correo-sitio] ${projectId} · plantilla «${event}» guardada`);
      res.json({ ok: true, template: t.template, payUpdated });
    } catch (err) {
      console.warn(`[correo-sitio] ${projectId} · no se pudo guardar la plantilla:`, err?.message ?? err);
      res.status(502).json({ error: 'No se pudo guardar', code: 'SAVE_FAILED' });
    }
  });

  // «Enviarme una prueba»: lo que está en pantalla (aunque no se haya guardado), con datos de muestra, al correo de quien la pide.
  app.post('/api/projects/:projectId/site-mail/:event/test', async (req, res) => {
    const { projectId, event } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!siteMail.on()) return res.status(404).json({ error: 'Not enabled', code: 'OFF' });
    const to = req.user?.email;
    if (!to) return res.status(400).json({ error: 'no email on session', code: 'NO_EMAIL' });
    const t = await templateFrom(projectId, event, req.body);
    if (!t.template) return res.status(t.status).json(t.json);
    const { data: project } = await supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle();
    const g = await siteGoogleFor(projectId);
    const link = event === 'booking_confirmed' ? { label: 'Entrar a Google Meet', url: 'https://meet.google.com/' } : null;
    const r = await siteMail.send({ projectId, event, to, test: true, template: t.template, google: g, link, values: { ...sampleFor(event), negocio: project?.name } });
    console.log(`[correo-sitio] ${projectId} · prueba «${event}» ${r.sent ? `enviada (${r.via})` : 'NO enviada'}`);
    if (!r.sent) return res.status(502).json({ error: 'No se pudo enviar la prueba', code: 'TEST_FAILED' });
    res.json({ sent: true, via: r.via });
  });
}
