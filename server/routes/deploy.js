import { refreshVendorIfConnected } from '../staticDb.js';
import sharp from 'sharp';
import { createStaticDeploy, isTextual } from '../staticPublish.js';
import { isPublishable } from '../../src/utils/staticSite.js';
import { auditSite } from '../siteAudit.js';
import { visitTag } from '../siteVisits.js';
import { verifyTag } from '../searchConsole.js';
import { mapLimit } from '../mapLimit.js';

export function registerDeploy(app, deps) {
  const { appUrl, cfSites, onDeployed, refreshPendingDomains, requireProjectOwnership, sitePreviewStore, siteUrlFor, supabaseAdmin, supabaseStaticDbRepo, syncAuthSiteUrl } = deps;

  const readBytes = async (projectId, row) => {
    const src = sitePreviewStore.makeSource({ projectId, versionId: null });
    if (row.stored_in === 'files') return src.openText(row.path);
    const obj = await src.openObject(row.path);
    if (!obj) return null;
    const chunks = [];
    for await (const c of obj.stream) chunks.push(c);   // un archivo a la vez (≤ 10 MB); el sitio completo ≤ 80 MB
    return Buffer.concat(chunks);
  };

  // W3: revisión antes de publicar (solo avisa; no llama a ningún modelo). La usan Publicar, «Revisar sitio» y el conector de Claude (WN6 M1).
  const auditProject = async (projectId) => {
    const rows = (await sitePreviewStore.listSiteFiles(projectId)).filter((r) => isPublishable(r.path));
    const files = await mapLimit(rows, 8, async (row) => {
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
      return f;
    });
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
  // CF4: todo se publica en el servidor de sitios de Cloudflare y solo con dominio (sin dominio: NO_DOMAIN).
  app.post('/api/deploy/:projectId', createStaticDeploy({
    getKind: async (id) => {
      if (!supabaseAdmin) return null;
      const r = await supabaseAdmin.from('forge_projects').select('kind').eq('id', id).maybeSingle();
      return r.error ? null : (r.data?.kind ?? null);   // sin la columna (migración 20240150 sin aplicar): se trata como generado
    },
    requireOwner: requireProjectOwnership,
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
      const site = await siteUrlFor(id, url);
      if (supabaseAdmin) await supabaseAdmin.from('forge_projects').update({ deployment_url: site, last_deployed_at: new Date().toISOString() }).eq('id', id);
      const fullUrl = /^https?:\/\//.test(site) ? site : `https://${site}`;
      // D3: el Auth del proyecto conoce la dirección publicada y su lista de direcciones permitidas (como en los generados). No bloquea ni espera.
      void syncAuthSiteUrl(id, fullUrl);
      // Auto-medición Lighthouse tras publicar (2026-12-29): corre en segundo plano sin frenar la publicación.
      if (onDeployed) void Promise.resolve(onDeployed(id, fullUrl)).catch(() => {});
    },
    cf: cfSites,
    ownOriginFor: (id) => siteUrlFor(id, null),   // W5: dominio propio activo o null
  }));

  // B-4 (Samuel 1A): volver a la publicación anterior (sitio importado ya publicado dos veces o más). Lo usa el conector de Claude.
  app.post('/api/deploy/:projectId/rollback', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const sites = cfSites();
    if (!sites || !supabaseAdmin) return res.status(503).json({ error: 'El servicio de sitios no está configurado.', code: 'SITES_UNAVAILABLE' });
    try {
      const { data: p } = await supabaseAdmin.from('forge_projects').select('kind, deployment_url').eq('id', projectId).maybeSingle();
      if (p?.kind !== 'static' || !p.deployment_url) return res.status(409).json({ error: 'Este sitio no está publicado.', code: 'NOT_PUBLISHED' });
      await sites.rollback({ projectId });
      res.json({ ok: true, url: p.deployment_url });
    } catch (err) {
      if (err?.code === 'NO_PREVIOUS') return res.status(409).json({ error: 'No hay una publicación anterior a la cual volver.', code: 'NO_PREVIOUS' });
      console.error('[deploy] volver a la anterior:', err?.code ?? err?.message ?? err);
      res.status(502).json({ error: 'No se pudo volver a la publicación anterior.', code: err?.code ?? 'ROLLBACK_FAILED' });
    }
  });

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
    // Dominio propio (2026-10-25): la URL publicada es el dominio activo; se avisa cuál se está conectando.
    let connectingDomain = null;
    let hasActive = false;
    try {
      const { data: rows } = await supabaseAdmin.from('forge_domains').select('*').eq('project_id', projectId).order('created_at', { ascending: true });
      const fresh = await refreshPendingDomains(projectId, rows ?? []);
      connectingDomain = fresh.find((d) => d.status === 'pending')?.domain ?? null;
      hasActive = fresh.some((d) => d.status === 'active');
    } catch { /* sin dominios: se muestra la guardada */ }
    // CF2: nunca publicado + sin dominio activo → Publicar pide primero el dominio.
    const needsDomain = !data?.deployment_url && !hasActive;
    res.json({
      url: data?.deployment_url ? await siteUrlFor(projectId, data.deployment_url) : null,
      connectingDomain,
      needsDomain,
      lastDeployedAt: data?.last_deployed_at ?? null,
      status: data?.deployment_url ? 'deployed' : 'never',
    });
  });
  return { auditProject };
}
