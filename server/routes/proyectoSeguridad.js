import { randomUUID } from 'node:crypto';
import { buildIgnoreEntry, withEntry, withoutKey, findingKey, applyIgnored } from '../securityIgnored.js';
import { TRIAGE_SYSTEM, buildTriageMessage, decideTriage } from '../securityTriage.js';
import { selectAll } from '../selectAll.js';

export function registerProyectoSeguridad(app, deps) {
  const { readSecurityIgnored, requireProjectOwnership, runProjectSecurityCheck, supabaseAdmin, callModel, accumulate } = deps;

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

  // B8a: «Revisar» de la pestaña. El chequeo de siempre y, si hay hallazgos, UNA llamada a la IA (cobrada por x-forge-intent-id):
  // los avisos intencionales se ignoran solos; los graves intencionales vuelven como sugerencia para que una persona confirme.
  // triage: 'ok' | 'skipped' (nada que revisar) | 'failed' (la IA no contestó: los hallazgos se muestran tal cual).
  app.post('/api/projects/:projectId/security-triage', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const check = await runProjectSecurityCheck(projectId);
    const base = { database: check.database, findings: check.findings, ignored: check.ignored, checkedAt: check.checkedAt, suggestions: [] };
    if (check.findings.length === 0 || !callModel) return res.json({ ...base, triage: 'skipped' });
    let decision;
    try {
      const { data: rows } = await selectAll(() => supabaseAdmin.from('forge_files').select('path, content').eq('project_id', projectId));
      const files = new Map((rows ?? []).map((r) => [r.path, r.content ?? '']));
      const lang = req.body?.lang === 'en' ? 'en' : 'es';
      const out = await callModel({ system: [{ type: 'text', text: TRIAGE_SYSTEM }], messages: [{ role: 'user', content: buildTriageMessage(check.findings, files, check.ignored, lang) }], tools: [], timeoutMs: 60000 });
      const u = out.usage ?? {};
      accumulate?.(req.headers['x-forge-intent-id'] || randomUUID(), { userId: req.userId, projectId, intentType: 'security_triage', tokensInput: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), tokensOutput: u.output_tokens ?? 0 }, Date.now());
      decision = decideTriage((out.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join(''), check.findings);
    } catch (e) {
      console.warn(`[security] ${projectId} · revisión con IA fallida:`, e?.message ?? e);
      return res.json({ ...base, triage: 'failed' });
    }
    // Los avisos que la IA juzgó intencionales se guardan como ignorados por la IA (mismas reglas que el POST de arriba).
    const current = await readSecurityIgnored(projectId);
    let list = current.list;
    for (const item of current.available ? decision.ignore : []) {
      const { entry } = buildIgnoreEntry({ key: findingKey(item.finding), reason: item.reason, by: 'ai' }, check.all);
      if (entry) list = withEntry(list, entry);
    }
    if (list !== current.list) {
      const { error } = await supabaseAdmin.from('forge_projects').update({ security_ignored: list }).eq('id', projectId);
      if (error) list = current.list;   // sin guardar: siguen como problema
      else console.log(`[security] ${projectId} · la IA ignoró ${list.length - current.list.length} aviso(s)`);
    }
    const { active } = applyIgnored(check.all, list);
    res.json({ ...base, findings: active, ignored: list, suggestions: decision.suggest.map((s) => ({ key: findingKey(s.finding), reason: s.reason })), triage: 'ok' });
  });
}
