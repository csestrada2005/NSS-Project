// Quién puede ver un sitio importado. Mudado de server/routes/analiticas.js (BX1, 2026-12-23) sin cambiar lógica, para que
// BiuBox (server/routes/biubox.js) use exactamente las mismas reglas que las analíticas.
import { isTeamRole } from './aiGuard.js';

export function makeSiteAccess(supabaseAdmin) {
  /** Dueño o equipo → la fila del proyecto; si no, contesta el error y devuelve null. */
  async function projectFor(req, res) {
    const { projectId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) { res.status(404).json({ error: 'Project not found' }); return null; }
    if (!supabaseAdmin) { res.status(503).json({ error: 'Database not configured' }); return null; }
    const [{ data: p, error }, { data: me }] = await Promise.all([
      supabaseAdmin.from('forge_projects').select('id, user_id, kind, deployment_url, count_visits, last_deployed_at').eq('id', projectId).maybeSingle(),
      supabaseAdmin.from('profiles').select('role').eq('id', req.userId).maybeSingle(),
    ]);
    if (error) { res.status(500).json({ error: 'Could not read project' }); return null; }
    if (!p) { res.status(404).json({ error: 'Project not found' }); return null; }
    if (p.user_id !== req.userId && !isTeamRole(me?.role)) { res.status(403).json({ error: 'Forbidden' }); return null; }
    return p;
  }

  // ANALÍTICAS EN EL PANEL DEL CLIENTE (2026-12-12): el cliente del proyecto o su socio ven, SOLO LEYENDO, lo del sitio ligado a su
  // grupo (crm_project_links; si no, la versión publicada). Quien no es cliente de ese grupo recibe 404 (no se revela si existe).
  async function clientSiteFor(req, res) {
    const { groupId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(groupId)) { res.status(404).json({ error: 'Not found' }); return null; }
    if (!supabaseAdmin) { res.status(503).json({ error: 'Database not configured' }); return null; }
    const { data: g, error } = await supabaseAdmin.from('crm_groups').select('kind, deal_id').eq('id', groupId).maybeSingle();
    if (error) { res.status(500).json({ error: 'Could not read project' }); return null; }
    const { data: d } = g?.kind === 'project' && g.deal_id ? await supabaseAdmin.from('deals').select('id, client_profile_id').eq('id', g.deal_id).maybeSingle() : { data: null };
    const isPartner = async () => Boolean((await supabaseAdmin.from('crm_deal_partners').select('profile_id').eq('deal_id', d.id).eq('profile_id', req.userId).maybeSingle()).data);
    if (!d || (d.client_profile_id !== req.userId && !(await isPartner()))) { res.status(404).json({ error: 'Not found' }); return null; }
    const [{ data: link }, { data: prev }] = await Promise.all([
      supabaseAdmin.from('crm_project_links').select('forge_project_id').eq('group_id', groupId).maybeSingle(),
      supabaseAdmin.from('crm_client_previews').select('forge_project_id').eq('group_id', groupId).maybeSingle(),
    ]);
    const pid = link?.forge_project_id ?? prev?.forge_project_id ?? null;
    const { data: p } = pid ? await supabaseAdmin.from('forge_projects').select('id, deployment_url, count_visits').eq('id', pid).maybeSingle() : { data: null };
    return { p: p ?? null };
  }

  return { projectFor, clientSiteFor };
}
