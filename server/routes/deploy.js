import { refreshVendorIfConnected } from '../staticDb.js';
import sharp from 'sharp';
import { createStaticDeploy, isTextual } from '../staticPublish.js';
import { isPublishable } from '../../src/utils/staticSite.js';
import { auditSite } from '../siteAudit.js';
import { visitTag } from '../siteVisits.js';
import { verifyTag } from '../searchConsole.js';

export function registerDeploy(app, deps) {
  const { VERCEL_TOKEN, appUrl, cfSites, siteHostFor, refreshPendingDomains, requireProjectOwnership, sitePreviewStore, siteUrlFor, supabaseAdmin, supabaseStaticDbRepo, syncAuthSiteUrl, vercelApiUrl } = deps;

  const readBytes = async (projectId, row) => {
    const src = sitePreviewStore.makeSource({ projectId, versionId: null });
    if (row.stored_in === 'files') return src.openText(row.path);
    const obj = await src.openObject(row.path);
    if (!obj) return null;
    const chunks = [];
    for await (const c of obj.stream) chunks.push(c);   // un archivo a la vez (≤ 10 MB); el sitio completo ≤ 25 MB
    return Buffer.concat(chunks);
  };

  // W3: revisión antes de publicar (solo avisa; no llama a ningún modelo). La usan Publicar, «Revisar sitio» y el conector de Claude (WN6 M1).
  const auditProject = async (projectId) => {
    const rows = (await sitePreviewStore.listSiteFiles(projectId)).filter((r) => isPublishable(r.path));
    const files = [];
    for (const row of rows) {
      const f = { path: row.path, size: Number(row.size_bytes) || 0 };
      const raster = /^image\/(jpeg|png|webp|gif|avif)$/i.test(row.content_type ?? '');
      if (isTextual(row.content_type) || raster) {
        const bytes = await readBytes(projectId, row).catch(() => null);
        if (bytes) {
          if (!f.size) f.size = bytes.length;
          if (raster) f.width = (await sharp(bytes).metadata().catch(() => ({}))).width ?? null;
          else f.text = bytes.toString('utf8');
        }
      }
      files.push(f);
    }
    return auditSite(files);
  };
  app.get('/api/deploy/:projectId/audit', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    try {
      res.json(await auditProject(projectId));
    } catch (err) {
      console.error('[deploy] audit error:', err?.message ?? err);
      res.status(500).json({ error: 'audit_failed' });
    }
  });

  // A3 (2026-11-10): publicar un sitio importado ('static') SIN compilar. Va ANTES del endpoint de abajo, que no se tocó: para cualquier
  // proyecto que no sea 'static' este middleware llama a next() y todo sigue exactamente igual (server/staticPublish.js).
  // CF2: con el servidor de sitios listo, un proyecto que nunca se publicó ya no va a Vercel: se publica solo con dominio.
  // Lo que ya vive en Vercel sigue ahí (CF4). Sin poder leer el proyecto: lo de siempre.
  const publishHostFor = async (id) => {
    const h = await siteHostFor(id);
    if (h === 'cloudflare' || !cfSites() || !supabaseAdmin) return h;
    const { data, error } = await supabaseAdmin.from('forge_projects').select('deployment_url').eq('id', id).maybeSingle();
    return error || !data || data.deployment_url ? h : 'cloudflare';
  };

  app.post('/api/deploy/:projectId', createStaticDeploy({
    getKind: async (id) => {
      if (!supabaseAdmin) return null;
      const r = await supabaseAdmin.from('forge_projects').select('kind').eq('id', id).maybeSingle();
      return r.error ? null : (r.data?.kind ?? null);   // sin la columna (migración 20240150 sin aplicar): se trata como generado
    },
    requireOwner: requireProjectOwnership,
    vercel: () => (VERCEL_TOKEN ? { token: VERCEL_TOKEN, apiUrl: vercelApiUrl } : null),
    listSiteFiles: sitePreviewStore.listSiteFiles,
    // B7a: interruptor «Contar visitas» (sin la columna, migración 20240161 sin aplicar: sin contador).
    visitTagFor: async (id) => {
      if (!supabaseAdmin) return null;
      const r = await supabaseAdmin.from('forge_projects').select('count_visits').eq('id', id).maybeSingle();
      return !r.error && r.data?.count_visits === true ? visitTag(id, appUrl()) : null;
    },
    // B9c: etiqueta de Google Search Console (sin la columna, migración 20240165 sin aplicar: sin etiqueta).
    homeHeadTagFor: async (id) => {
      if (!supabaseAdmin) return null;
      const r = await supabaseAdmin.from('forge_projects').select('search_console').eq('id', id).maybeSingle();
      return r.error ? null : verifyTag(r.data?.search_console?.token);
    },
    beforeDeploy: async (projectId) => { const r = supabaseStaticDbRepo(supabaseAdmin); if (r) await refreshVendorIfConnected(r, projectId); },
    readBytes,
    saveDeployment: async (id, url) => {
      // W5: con dominio propio activo se guarda el dominio (la dirección de Vercel ya se quitó o está de más).
      const site = await siteUrlFor(id, url);
      if (supabaseAdmin) await supabaseAdmin.from('forge_projects').update({ deployment_url: site, last_deployed_at: new Date().toISOString() }).eq('id', id);
      // D3: el Auth del proyecto conoce la dirección publicada y su lista de direcciones permitidas (como en los generados). No bloquea ni espera.
      void syncAuthSiteUrl(id, /^https?:\/\//.test(site) ? site : `https://${site}`);
    },
    siteUrlFor: (id, url) => siteUrlFor(id, url),
    siteHostFor: publishHostFor,   // CF1: 'cloudflare' → servidor de sitios; CF2: lo nunca publicado también (sin dominio: NO_DOMAIN)
    cf: cfSites,
    ownOriginFor: (id) => siteUrlFor(id, null),   // W5: dominio propio activo o null
  }));

  // W1: publicar un generado (camino retirado) ya no se puede; los importados salen por la ruta de arriba.
  app.post('/api/deploy/:projectId', (req, res) => res.status(410).json({ error: 'gone', reason: 'El generador de sitios se retiró.' }));

  app.get('/api/deploy/:projectId/status', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.json({ status: 'never', url: null, lastDeployedAt: null });
    const { data } = await supabaseAdmin
      .from('forge_projects')
      .select('deployment_url, last_deployed_at')
      .eq('id', projectId)
      .single();
    // Dominio propio (2026-10-25): la URL publicada es el dominio activo; mientras se conecta se sigue mostrando la de Vercel
    // y se avisa cuál se está conectando.
    let connectingDomain = null;
    let hasActive = false;
    try {
      const { data: rows } = await supabaseAdmin.from('forge_domains').select('*').eq('project_id', projectId).order('created_at', { ascending: true });
      const fresh = await refreshPendingDomains(projectId, rows ?? []);
      connectingDomain = fresh.find((d) => d.status === 'pending')?.domain ?? null;
      hasActive = fresh.some((d) => d.status === 'active');
    } catch { /* sin dominios: se muestra la de Vercel */ }
    // CF2: nunca publicado + servidor de sitios listo + sin dominio activo → Publicar pide primero el dominio.
    const needsDomain = !data?.deployment_url && Boolean(cfSites()) && !hasActive;
    res.json({
      url: data?.deployment_url ? await siteUrlFor(projectId, data.deployment_url) : null,
      vercelUrl: data?.deployment_url ?? null,
      connectingDomain,
      needsDomain,
      lastDeployedAt: data?.last_deployed_at ?? null,
      status: data?.deployment_url ? 'deployed' : 'never',
    });
  });
  return { auditProject };
}
