import { buildIgnoreEntry, withEntry, withoutKey } from '../securityIgnored.js';

export function registerProyectoSeguridad(app, deps) {
  const { readSecurityIgnored, requireProjectOwnership, runProjectSecurityCheck, supabaseAdmin } = deps;

  app.get('/api/projects/:projectId/security-ignored', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { list } = await readSecurityIgnored(projectId);
    res.json({ ignored: list });
  });

  app.post('/api/projects/:projectId/security-ignored', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const current = await readSecurityIgnored(projectId);
    if (!current.available) return res.status(503).json({ error: 'column_missing' });
    // Sólo se ignora un hallazgo que existe AHORA (se vuelve a revisar aquí).
    const { all } = await runProjectSecurityCheck(projectId);
    const { entry, error } = buildIgnoreEntry(req.body ?? {}, all);
    if (error) return res.status(400).json({ error });
    const { error: saveErr } = await supabaseAdmin.from('forge_projects')
      .update({ security_ignored: withEntry(current.list, entry) }).eq('id', projectId);
    if (saveErr) return res.status(500).json({ error: 'save_failed' });
    console.log(`[security] ${projectId} · ignorado por ${entry.by}: ${entry.kind} ${entry.table ?? entry.path ?? ''}`);
    res.json({ ok: true, entry });
  });

  app.delete('/api/projects/:projectId/security-ignored', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const current = await readSecurityIgnored(projectId);
    if (!current.available) return res.status(503).json({ error: 'column_missing' });
    const { error } = await supabaseAdmin.from('forge_projects')
      .update({ security_ignored: withoutKey(current.list, req.body?.key) }).eq('id', projectId);
    if (error) return res.status(500).json({ error: 'save_failed' });
    res.json({ ok: true });
  });

  app.post('/api/projects/:projectId/security-check', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { database, findings, ignored, checkedAt } = await runProjectSecurityCheck(projectId);
    res.json({ database, findings, ignored, checkedAt });
  });
}
