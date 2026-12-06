// Ciclo del proyecto: borrar proyecto (con su base), publicar y listar Edge Functions, logs y uso (Panel Cloud). Mudado de server.js (B5.10a) sin cambiar lógica: el texto de cada ruta es el original.
// Lo compartido con server.js llega por `deps`.
import { deleteProjectWithDatabase, refFromSupabaseUrl } from '../projectDelete.js';
import { grantCovering } from '../domainGrants.js';
import { deployEdgeFunctionViaManagement, validateEdgeFunctionDeployRequest } from '../edgeFunctionDeploy.js';
import {
  validateProjectRefRequest,
  validateLogsRequest,
  fetchProjectEdgeFunctionsList,
  fetchProjectLogs,
  fetchProjectUsage,
} from '../projectManagementApi.js';

export function registerProyectoCiclo(app, deps) {
  const { SUPABASE_MANAGEMENT_TOKEN, SUPABASE_URL, cfSites, siteHostFor, requireProjectOwnership, supabaseAdmin } = deps;

  /** CF3: dominios (con su zona) de un proyecto servido por Cloudflare; null si es de Vercel o no hay servidor de sitios. */
  async function cfSiteOf(projectId) {
    if (!cfSites?.() || (await siteHostFor(projectId)) !== 'cloudflare') return null;
    const [{ data: ds, error: e1 }, { data: gs, error: e2 }] = await Promise.all([
      supabaseAdmin.from('forge_domains').select('domain').eq('project_id', projectId),
      supabaseAdmin.from('forge_domain_grants').select('domain, project_id, zone_id').eq('project_id', projectId),
    ]);
    if (e1 || e2) throw new Error((e1 ?? e2).message);
    const domains = (ds ?? []).map((d) => ({ d, g: grantCovering(gs ?? [], d.domain) })).filter((x) => x.g?.zone_id)
      .map((x) => ({ domain: x.d.domain, zone: { id: x.g.zone_id, name: x.g.domain } }));
    return { domains };
  }

  app.delete('/api/projects/:projectId', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref')
      .eq('id', projectId)
      .single();
    const ref = project?.supabase_project_ref ?? null;
    // CF3: se leen ANTES de borrar (las filas se van con el proyecto) para soltar sus dominios del servidor de sitios.
    const cfSite = await cfSiteOf(projectId).catch((err) => { console.error(`[projects/delete] ${projectId} sin datos del sitio:`, err?.message ?? err); return null; });
    const { status, body } = await deleteProjectWithDatabase({
      ref,
      mainRef: refFromSupabaseUrl(SUPABASE_URL),
      token: SUPABASE_MANAGEMENT_TOKEN,
      fetchImpl: fetch,
      deleteRow: () => supabaseAdmin.from('forge_projects').delete().eq('id', projectId),
    });
    console.log(`[projects/delete] ${projectId} ref=${ref ?? 'none'} → ${status}`);
    if (status === 200 && cfSite) await cfSites().removeSite({ projectId, domains: cfSite.domains });
    res.status(status).json(body);
  });

  // ---------------------------------------------------------------------------
  // Despliegue de una Edge Function generada por la IA, contra la Supabase DEL
  // PROYECTO GENERADO — nunca la principal (ver AVISO en server/edgeFunctionDeploy.js).
  // Antes de esto, SupabaseService.deployEdgeFunction() era un mock (sólo
  // console.log): el archivo se escribía en el proyecto pero jamás llegaba a
  // existir en ninguna Supabase real.
  // ---------------------------------------------------------------------------
  app.post('/api/projects/:projectId/edge-functions/deploy', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    if (!SUPABASE_MANAGEMENT_TOKEN) {
      return res.status(503).json({ error: 'Edge function deploy not configured' });
    }

    const { slug, code } = req.body || {};

    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref')
      .eq('id', projectId)
      .single();

    // REGLA DURA: sin `supabase_project_ref` no hay a qué desplegar. Nunca cae a
    // VITE_SUPABASE_URL, a un ref por defecto, ni al proyecto principal — ese
    // fallback es exactamente el bug que este endpoint existe para matar.
    const ref = project?.supabase_project_ref;
    const decision = validateEdgeFunctionDeployRequest({ slug, code, projectRef: ref });
    if (!decision.ok) {
      return res.status(decision.status).json({ error: decision.error, code: decision.code });
    }

    try {
      await deployEdgeFunctionViaManagement(ref, SUPABASE_MANAGEMENT_TOKEN, slug, code);
      return res.status(201).json({ ok: true, slug });
    } catch (err) {
      // Mensaje COMPLETO de la Management API solo en el log server-side, mismo
      // patrón que [BOOTSTRAP_FAILED:...].
      console.error(`[EdgeFunctionDeploy] [FUNCTION_DEPLOY_FAILED:${slug}]`, err.message);
      const status = err.status && err.status < 500 ? err.status : 502;
      return res.status(status).json({ error: 'Edge function deploy failed', code: 'DEPLOY_FAILED', slug });
    }
  });

  // ---------------------------------------------------------------------------
  // Panel Cloud (bucket 5, ítem 1) — lectura server-mediada de la Management API
  // de Supabase para el proyecto GENERADO, nunca el principal. Reemplaza la
  // única implementación previa de EdgeFunctionsPanel/LogsViewer/UsagePanel,
  // que sacaba SUPABASE_SERVICE_ROLE_KEY de forge_secrets al navegador y la
  // usaba ahí mismo como Authorization: Bearer contra api.supabase.com — dos
  // fallas (llave de servicio expuesta al cliente, Y era la llave equivocada:
  // la Management API pide SUPABASE_MANAGEMENT_TOKEN, no una service_role
  // key). Ver server/projectManagementApi.js para el detalle completo.
  // ---------------------------------------------------------------------------

  app.get('/api/projects/:projectId/edge-functions', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    if (!SUPABASE_MANAGEMENT_TOKEN) {
      return res.status(503).json({ error: 'Edge function deploy not configured' });
    }

    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref')
      .eq('id', projectId)
      .single();

    const ref = project?.supabase_project_ref;
    const decision = validateProjectRefRequest({ projectRef: ref });
    if (!decision.ok) {
      return res.status(decision.status).json({ error: decision.error, code: decision.code });
    }

    try {
      const functions = await fetchProjectEdgeFunctionsList(ref, SUPABASE_MANAGEMENT_TOKEN);
      return res.json({ functions });
    } catch (err) {
      console.error(`[ProjectManagementApi] [FUNCTIONS_LIST_FAILED:${projectId}]`, err.message);
      const status = err.status && err.status < 500 ? err.status : 502;
      return res.status(status).json({ error: 'Failed to list edge functions', code: 'LIST_FAILED' });
    }
  });

  app.get('/api/projects/:projectId/logs', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    if (!SUPABASE_MANAGEMENT_TOKEN) {
      return res.status(503).json({ error: 'Edge function deploy not configured' });
    }

    const { source } = req.query;

    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref')
      .eq('id', projectId)
      .single();

    const ref = project?.supabase_project_ref;
    const decision = validateLogsRequest({ projectRef: ref, source });
    if (!decision.ok) {
      return res.status(decision.status).json({ error: decision.error, code: decision.code });
    }

    try {
      const logs = await fetchProjectLogs(ref, SUPABASE_MANAGEMENT_TOKEN, source);
      return res.json(logs);
    } catch (err) {
      console.error(`[ProjectManagementApi] [LOGS_FETCH_FAILED:${projectId}]`, err.message);
      const status = err.status && err.status < 500 ? err.status : 502;
      return res.status(status).json({ error: 'Failed to fetch logs', code: 'LOGS_FAILED' });
    }
  });

  app.get('/api/projects/:projectId/usage', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    if (!SUPABASE_MANAGEMENT_TOKEN) {
      return res.status(503).json({ error: 'Edge function deploy not configured' });
    }

    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref')
      .eq('id', projectId)
      .single();

    const ref = project?.supabase_project_ref;
    const decision = validateProjectRefRequest({ projectRef: ref });
    if (!decision.ok) {
      return res.status(decision.status).json({ error: decision.error, code: decision.code });
    }

    try {
      const usage = await fetchProjectUsage(ref, SUPABASE_MANAGEMENT_TOKEN);
      return res.json(usage);
    } catch (err) {
      console.error(`[ProjectManagementApi] [USAGE_FETCH_FAILED:${projectId}]`, err.message);
      const status = err.status && err.status < 500 ? err.status : 502;
      return res.status(status).json({ error: 'Failed to fetch usage', code: 'USAGE_FAILED' });
    }
  });
}
