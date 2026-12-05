// Dominios del sitio (Cloudflare): buscar, comprar, conectar y quitar. Rutas de Wyrd (requieren sesión).
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import { connectDomain, grantCovering } from '../domainGrants.js';
import { connectSite, disconnectSite, siteTargets } from '../domainSite.js';
import { searchDomains, purchaseDomain, DEFAULT_MAX_PRICE_USD } from '../domainPurchase.js';

export function registerDominios(app, deps) {
  const { CLOUDFLARE_API_KEY, cfSites, siteHostFor, setSiteHost, refreshPendingDomains, requireProjectOwnership, restoreVercelAddress, retireVercelAddressSoon, supabaseAdmin, syncAuthSiteUrl, vercelFor } = deps;

  const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;

  // ---------------------------------------------------------------------------
  // Phase 4: Cloudflare domain management
  // ---------------------------------------------------------------------------
  
  const DOMAIN_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9-_.]+\.[a-zA-Z]{2,}$/;

  app.post('/api/domains/:projectId', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const { domain } = req.body;
  
    if (!domain || !DOMAIN_REGEX.test(domain)) {
      return res.status(400).json({ error: 'Invalid domain format' });
    }
  
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  
    // Get project's deployment URL
    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('deployment_url')
      .eq('id', projectId)
      .single();
  
    // CF1: un proyecto que nunca se publicó en Vercel se conecta al servidor de sitios (no hace falta publicar antes).
    let host = null;
    try { host = await siteHostFor(projectId); } catch { /* sin la columna: se decide abajo */ }
    const useCf = host === 'cloudflare' || (!project?.deployment_url && Boolean(cfSites()));
    if (useCf && !cfSites()) return res.status(503).json({ error: 'El servicio de sitios no está configurado.', code: 'SITES_UNAVAILABLE' });
    if (useCf && host !== 'cloudflare') {
      try { await setSiteHost(projectId, 'cloudflare'); } catch {
        return res.status(503).json({ error: 'Falta aplicar la migración 20240171 (site_host).', code: 'MIGRATION_MISSING' });
      }
    }
    if (!useCf && !project?.deployment_url) {
      return res.status(400).json({ error: 'Deploy the project first before adding a domain' });
    }
  
    if (!CLOUDFLARE_API_KEY) {
      // Insert as pending without CF record
      const { data: domainRow, error } = await supabaseAdmin
        .from('forge_domains')
        .insert({ project_id: projectId, domain, status: 'pending' })
        .select()
        .single();
      if (error) return res.status(500).json({ error: error.message });
      return res.json({ id: domainRow.id, domain, status: 'pending' });
    }
  
    // F1 (2026-10-25): sólo dominios ASIGNADOS a este proyecto (forge_domain_grants) o traídos de afuera; los demás dominios de
    // la cuenta de Cloudflare de Nebu (de otros clientes) se rechazan sin escribir nada. F2: ya asignado, se registra en el
    // proyecto de Vercel y se escriben (sin proxy) SÓLO los registros del sitio; «activo» llega cuando Vercel verifica.
    if (!CLOUDFLARE_ACCOUNT_ID) return res.status(503).json({ error: 'Cloudflare account not configured', code: 'UNAVAILABLE' });
    let row = null;
    try {
      const { data: me } = await supabaseAdmin.from('profiles').select('role').eq('id', req.userId).maybeSingle();
      const r = await connectDomain({
        projectId, rawDomain: domain, token: CLOUDFLARE_API_KEY, accountId: CLOUDFLARE_ACCOUNT_ID,
        team: me?.role === 'admin' || me?.role === 'dev',
        assignGrant: async (g) => {
          const { error } = await supabaseAdmin.from('forge_domain_grants').upsert(g, { onConflict: 'domain' });
          if (error) throw new Error(`grant assign: ${error.message}`);
        },
        grantsFor: async (names) => {
          const { data, error } = await supabaseAdmin.from('forge_domain_grants').select('domain, project_id, zone_id').in('domain', names);
          if (error) throw Object.assign(new Error(`grants: ${error.message}`), { code: 'GRANTS_UNAVAILABLE' }); // sin tabla: nada pasa
          return data ?? [];
        },
        insertGrant: async (g) => {
          const { error } = await supabaseAdmin.from('forge_domain_grants').insert(g);
          if (error) throw new Error(`grant insert: ${error.message}`);
        },
        insertDomain: async (d) => {
          const { data, error } = await supabaseAdmin.from('forge_domains').insert(d).select().single();
          if (error) throw new Error(`domain insert: ${error.message}`);
          row = data;
        },
      });
      let status = 'pending';
      const v = useCf ? null : vercelFor(projectId);
      if (useCf && !r.external) {   // de afuera: se conecta cuando Cloudflare active la zona (refreshPendingDomains)
        try {
          await cfSites().attachDomain({ projectId, domain: r.domain, zone: r.zone });
        } catch (siteErr) {
          if (row?.id) await supabaseAdmin.from('forge_domains').delete().eq('id', row.id);
          throw siteErr;
        }
        status = 'active';
        await supabaseAdmin.from('forge_domains').update({ status: 'active' }).eq('id', row.id);
        void syncAuthSiteUrl(projectId, `https://${siteTargets(r.domain, r.zone.name).primary}`);
      }
      if (v) {
        try {
          const site = await connectSite({ domain: r.domain, zone: r.zone, v, cfToken: CLOUDFLARE_API_KEY });
          if (site.verified) status = 'active';
        } catch (siteErr) {
          // Sin sitio conectado no queda una fila a medias: se quita (lo que Wyrd escribió ya se deshizo dentro de connectSite).
          if (row?.id) await supabaseAdmin.from('forge_domains').delete().eq('id', row.id);
          throw siteErr;
        }
        if (status === 'active') {
          await supabaseAdmin.from('forge_domains').update({ status: 'active' }).eq('id', row.id);
          void syncAuthSiteUrl(projectId, `https://${siteTargets(r.domain, r.zone.name).primary}`);
          retireVercelAddressSoon(projectId);
        }
      }
      console.log(`[Domains] ${projectId} · ${r.domain} conectado (${r.external ? 'de afuera, zona nueva' : 'asignado'}, ${status}${useCf ? ', servidor de sitios' : v ? '' : ', sin Vercel configurado'})`);
      res.json({ id: row?.id, domain: r.domain, status, nameServers: r.nameServers ?? null });
    } catch (err) {
      const code = err?.code;
      if (code === 'BAD_DOMAIN') return res.status(400).json({ error: 'Invalid domain format', code });
      if (code === 'NOT_GRANTED') {
        console.warn(`[Domains] ${projectId} · rechazado: dominio no asignado a este proyecto`);
        return res.status(403).json({ error: 'Este dominio no está asignado a este proyecto.', code });
      }
      if (code === 'GRANTS_UNAVAILABLE') return res.status(503).json({ error: 'Domain assignments not available', code });
      if (code === 'DNS_CONFLICT') {
        console.warn(`[Domains] ${projectId} · el dominio ya tiene registros que chocan; no se escribió nada`);
        return res.status(409).json({ error: 'El dominio ya tiene registros DNS que chocan con el sitio. Quítalos y vuelve a intentar.', code, conflicts: err.conflicts ?? [] });
      }
      console.error('[Domains] no se pudo conectar:', err?.message ?? err);
      // CF2: con código, el motivo («r2 bucket 403») va a la pantalla; sin código podría ser cualquier texto y no se muestra.
      res.status(502).json({ error: 'No se pudo conectar el dominio', code: code ?? 'CONNECT_FAILED', vercelCode: err?.vercelCode ?? null, detail: code ? err.message : null });
    }
  });

  // Comprar un dominio por la API de Registrar de Cloudflare (F4). GASTA DINERO REAL de Nebu: tope de precio, confirmación escrita,
  // sólo `standard` (server/domainPurchase.js). El dominio comprado queda asignado a ESTE proyecto.
  const MAX_DOMAIN_PRICE = Number(process.env.DOMAIN_MAX_PRICE_USD) || DEFAULT_MAX_PRICE_USD;

  app.get('/api/domains/:projectId/search', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!CLOUDFLARE_API_KEY || !CLOUDFLARE_ACCOUNT_ID) return res.status(503).json({ error: 'Domain purchase not configured', code: 'UNAVAILABLE' });
    try {
      const results = await searchDomains({ token: CLOUDFLARE_API_KEY, accountId: CLOUDFLARE_ACCOUNT_ID, q: req.query.q, maxPrice: MAX_DOMAIN_PRICE });
      res.json({ maxPrice: MAX_DOMAIN_PRICE, results });
    } catch (err) {
      if (err?.code === 'BAD_QUERY') return res.status(400).json({ error: 'Escribe un nombre para buscar', code: 'BAD_QUERY' });
      console.warn(`[Domains] ${projectId} · falló la búsqueda:`, err?.message ?? err);
      res.status(502).json({ error: 'No se pudo buscar', code: 'SEARCH_FAILED' });
    }
  });

  app.post('/api/domains/:projectId/purchase', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !CLOUDFLARE_API_KEY || !CLOUDFLARE_ACCOUNT_ID) return res.status(503).json({ error: 'Domain purchase not configured', code: 'UNAVAILABLE' });
    const { domain, confirm } = req.body ?? {};
    try {
      const r = await purchaseDomain({ token: CLOUDFLARE_API_KEY, accountId: CLOUDFLARE_ACCOUNT_ID, name: domain, confirm, maxPrice: MAX_DOMAIN_PRICE });
      console.log(`[Domains] COMPRA ${projectId} · ${r.domain} · ${r.price} USD · ${r.state}`);
      const { error } = await supabaseAdmin.from('forge_domain_grants').insert({ domain: r.domain, project_id: projectId, zone_id: r.zone.id, source: 'assigned' });
      if (error) {
        console.error(`[Domains] ¡${r.domain} SE COMPRÓ pero no se pudo asignar al proyecto ${projectId}! Asígnalo con scripts/domainAssign.mjs:`, error.message);
        return res.status(500).json({ error: 'El dominio se compró pero no se pudo asignar al proyecto. Avisa al equipo.', code: 'BOUGHT_NOT_ASSIGNED', domain: r.domain });
      }
      res.json({ domain: r.domain, price: r.price, state: r.state });
    } catch (err) {
      const code = err?.code;
      console.warn(`[Domains] ${projectId} · compra no realizada: ${code ?? err?.message}${code ? ` · ${err?.message}` : ''}${err?.state ? ` (${err.state})` : ''}${err?.detail ? ` · Cloudflare dice: ${err.detail}` : ''}`);
      const map = { BAD_DOMAIN: 400, CONFIRM_MISMATCH: 400, ALREADY_OWNED: 409, BUSY: 409, NOT_REGISTRABLE: 409, NOT_BUYABLE: 422, EXTENSION_NEEDS_DATA: 422 };
      if (map[code]) return res.status(map[code]).json({ error: 'No se compró', code, reason: err.reason ?? null, price: err.price ?? null });
      if (code === 'NOT_COMPLETED') return res.status(502).json({ error: 'El registro no terminó. Revisa Cloudflare antes de volver a intentar.', code, state: err.state });
      res.status(502).json({ error: 'No se pudo comprar', code: code ?? 'PURCHASE_FAILED', detail: err?.detail ?? null });
    }
  });

  // Dominios asignados a este proyecto (para elegir en «Ajustes → Dominio»). Nunca lista los de otros proyectos.
  app.get('/api/domains/:projectId/grants', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.json([]);
    const { data, error } = await supabaseAdmin.from('forge_domain_grants').select('domain, source').eq('project_id', projectId).order('domain');
    res.json(error ? [] : data ?? []);
  });

  app.get('/api/domains/:projectId', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.json([]);
  
    const { data: domains } = await supabaseAdmin
      .from('forge_domains')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: true });
  
    if (!domains) return res.json([]);
  
    const updated = await refreshPendingDomains(projectId, domains);
  
    res.json(updated);
  });

  app.delete('/api/domains/:domainId', async (req, res) => {
    const { domainId } = req.params;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  
    // Verify ownership
    const { data: domain } = await supabaseAdmin
      .from('forge_domains')
      .select('*, forge_projects(user_id)')
      .eq('id', domainId)
      .single();
  
    if (!domain) return res.status(404).json({ error: 'Domain not found' });
    if (domain.forge_projects?.user_id !== req.userId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
  
    // CF1: del servidor de sitios se quita el dominio y su entrada; no hay dirección de Vercel que regresar.
    let host = 'vercel';
    try { host = await siteHostFor(domain.project_id); } catch { /* sin la columna: Vercel */ }
    if (host === 'cloudflare') {
      try {
        const { data: gs } = await supabaseAdmin.from('forge_domain_grants').select('domain, project_id, zone_id').eq('project_id', domain.project_id);
        const g = grantCovering(gs ?? [], domain.domain);
        if (g?.zone_id && cfSites()) await cfSites().detachDomain({ domain: domain.domain, zone: { id: g.zone_id, name: g.domain } });
      } catch (err) {
        console.error('[Domains] no se pudo quitar del servidor de sitios:', err?.message ?? err);
      }
      await supabaseAdmin.from('forge_domains').delete().eq('id', domainId);
      // CF2: sin dominio activo el sitio ya no se sirve: se olvida la dirección publicada y Publicar vuelve a pedir dominio.
      const { data: left, error: leftErr } = await supabaseAdmin.from('forge_domains').select('id').eq('project_id', domain.project_id).eq('status', 'active');
      if (!leftErr && !left?.length) await supabaseAdmin.from('forge_projects').update({ deployment_url: null }).eq('id', domain.project_id);
      return res.status(204).send();
    }
    // F2: se quita de Vercel y SÓLO los registros que Wyrd creó (con su marca); nada más de la zona se toca.
    const v = vercelFor(domain.project_id);
    if (CLOUDFLARE_API_KEY && v) {
      try {
        const { data: gs } = await supabaseAdmin.from('forge_domain_grants').select('domain, project_id, zone_id').eq('project_id', domain.project_id);
        const g = grantCovering(gs ?? [], domain.domain);
        if (g?.zone_id) await disconnectSite({ domain: domain.domain, zone: { id: g.zone_id, name: g.domain }, v, cfToken: CLOUDFLARE_API_KEY });
      } catch (err) {
        console.error('[Domains] no se pudo desconectar del sitio:', err?.message ?? err);
      }
    }
  
    await supabaseAdmin.from('forge_domains').delete().eq('id', domainId);
    await restoreVercelAddress(domain.project_id);   // W5: sin dominio activo, el sitio no se queda con una dirección muerta
    res.status(204).send();
  });
}
