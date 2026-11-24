// Seguridad y revisiones del proyecto: seguridad ignorada, revisión visual en espera, registro del revisor, chequeo de seguridad y tablas con filas propias. Mudado de server.js (B5.10b) sin cambiar lógica: el texto de cada ruta es el original.
// runProjectSecurityCheck y readSecurityIgnored siguen en server.js (las usa también deploy.js) y llegan por `deps`.
import { fetchSecurityReport } from '../securityCheck.js';
import { liveTablesWithOwnRows } from '../../src/utils/rlsPolicyGuard.js';
import { buildIgnoreEntry, withEntry, withoutKey } from '../securityIgnored.js';
import { buildLintRun } from '../lintRuns.js';
import { buildPendingVisual, describeOutcome, OUTCOMES } from '../pendingVisualReview.js';

export function registerProyectoSeguridad(app, deps) {
  const { SUPABASE_MANAGEMENT_TOKEN, readSecurityIgnored, requireProjectOwnership, runProjectSecurityCheck, supabaseAdmin } = deps;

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

  // --- Revisión visual en espera (2026-10-18) --------------------------------
  // forge_projects.pending_visual_review (DB principal de Wyrd). Sin la columna:
  // `available: false` y el navegador sigue con su copia en memoria (como antes).
  app.get('/api/projects/:projectId/pending-visual-review', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { data, error } = await supabaseAdmin.from('forge_projects').select('pending_visual_review').eq('id', projectId).single();
    if (error) return res.json({ available: false, pending: null });
    res.json({ available: true, pending: data?.pending_visual_review ?? null });
  });

  app.put('/api/projects/:projectId/pending-visual-review', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { pending, error } = buildPendingVisual(req.body ?? {});
    if (error) return res.status(400).json({ error });
    const { error: saveErr } = await supabaseAdmin.from('forge_projects')
      .update({ pending_visual_review: pending }).eq('id', projectId);
    if (saveErr) return res.status(503).json({ error: 'column_missing' });
    console.log(describeOutcome(projectId, pending.kind, 'guardada',
      [pending.kind === 'repair' ? Object.keys(pending.candidate).join(', ') : '', pending.attempts ? `intento ${pending.attempts}` : ''].filter(Boolean).join(' · ')));
    res.json({ ok: true });
  });

  // Toma atómica: sólo un UPDATE condicionado a que siga siendo ESA pendiente gana
  // (dos pestañas a la vez: una la corre, la otra recibe taken=false).
  app.post('/api/projects/:projectId/pending-visual-review/take', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    if (!id) return res.status(400).json({ error: 'id_required' });
    const { data, error } = await supabaseAdmin.from('forge_projects')
      .update({ pending_visual_review: null })
      .eq('id', projectId)
      .eq('pending_visual_review->>id', id)
      .select('id');
    if (error) return res.json({ available: false, taken: false });
    res.json({ available: true, taken: (data ?? []).length > 0 });
  });

  app.post('/api/projects/:projectId/pending-visual-review/outcome', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const kind = req.body?.kind === 'repair' ? 'repair' : 'review';
    const outcome = OUTCOMES.includes(req.body?.outcome) ? req.body.outcome : null;
    if (!outcome) return res.status(400).json({ error: 'invalid_outcome' });
    const detail = typeof req.body?.detail === 'string' ? req.body.detail.slice(0, 200) : '';
    console.log(describeOutcome(projectId, kind, outcome, detail));
    res.json({ ok: true });
  });

  // --- Revisor por dirección: métrica por generación (2c, 2026-10-15) ---------
  // forge_lint_runs (DB principal de Wyrd), sin políticas: sólo service_role.
  app.post('/api/projects/:projectId/lint-runs', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const row = buildLintRun(projectId, req.body ?? {});
    if (row.error) return res.status(400).json({ error: row.error });
    const { error } = await supabaseAdmin.from('forge_lint_runs').insert(row.row);
    if (error) {
      console.warn(`[lint] ${projectId} · sin tabla de métricas o no se pudo guardar: ${error.message}`);
      return res.status(503).json({ error: 'not_saved' });
    }
    console.log(`[lint] ${projectId} · ${row.row.direction} · ${row.row.lane} · encontrado ${JSON.stringify(row.row.found)} · sin IA ${row.row.auto_fixed} · reparado ${row.row.repaired} · queda ${JSON.stringify(row.row.remaining)}`);
    res.json({ ok: true });
  });

  app.post('/api/projects/:projectId/security-check', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { database, findings, ignored, checkedAt } = await runProjectSecurityCheck(projectId);
    res.json({ database, findings, ignored, checkedAt });
  });

  // Cierre de B, entrega 3 (2026-10-21): tablas de la BASE REAL que ya tienen una política de filas propias, para no pedir
  // una reparación de más al generar. Sólo lee (la misma consulta del agente de seguridad). Sin base o con error: null
  // (no se sabe → se repara como siempre).
  app.get('/api/projects/:projectId/own-row-tables', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { data: project } = await supabaseAdmin.from('forge_projects').select('supabase_project_ref').eq('id', projectId).single();
    const ref = project?.supabase_project_ref;
    if (!ref || !SUPABASE_MANAGEMENT_TOKEN) return res.json({ tables: null });
    try {
      const report = await fetchSecurityReport(ref, SUPABASE_MANAGEMENT_TOKEN);
      res.json({ tables: [...liveTablesWithOwnRows(report.policies)] });
    } catch (err) {
      console.warn(`[security] ${projectId} · own-row-tables: no se pudo leer la base:`, err?.message ?? err);
      res.json({ tables: null });
    }
  });
}
