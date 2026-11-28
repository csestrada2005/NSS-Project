// B7b (2026-11-27): pestaña Analíticas de los sitios importados. Lee por el servidor (no directo a la base): la ve el dueño y todo el equipo
// (isTeamRole), un cliente no. Lighthouse corre aquí y audita SOLO la dirección publicada que dice la base (antes: función de Supabase que
// aceptaba cualquier dirección y cualquier proyecto). Llave opcional PAGESPEED_API_KEY (sin ella, la cuota compartida de Google).
import { isTeamRole } from '../aiGuard.js';
import { createLimiter } from '../formInbox.js';
import { mxToday, psiScores, summarizeVisits, visitRange } from '../siteVisits.js';

const SCORE_COLS = 'perf_score, a11y_score, best_practices_score, seo_score, lcp_ms, tbt_ms, cls, ttfb_ms, created_at';

export function registerAnaliticas(app, deps) {
  const { supabaseAdmin, logSitio, pageSpeedKey = () => process.env.PAGESPEED_API_KEY, fetchImpl = fetch } = deps;
  const lighthouseLimit = createLimiter(10);

  /** Dueño o equipo → la fila del proyecto; si no, contesta el error y devuelve null. */
  async function projectFor(req, res) {
    const { projectId } = req.params;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) { res.status(404).json({ error: 'Project not found' }); return null; }
    if (!supabaseAdmin) { res.status(503).json({ error: 'Database not configured' }); return null; }
    const [{ data: p, error }, { data: me }] = await Promise.all([
      supabaseAdmin.from('forge_projects').select('id, user_id, kind, deployment_url, count_visits').eq('id', projectId).maybeSingle(),
      supabaseAdmin.from('profiles').select('role').eq('id', req.userId).maybeSingle(),
    ]);
    if (error) { res.status(500).json({ error: 'Could not read project' }); return null; }
    if (!p) { res.status(404).json({ error: 'Project not found' }); return null; }
    if (p.user_id !== req.userId && !isTeamRole(me?.role)) { res.status(403).json({ error: 'Forbidden' }); return null; }
    return p;
  }
  const siteUrl = (p) => (p.deployment_url ? (/^https?:\/\//.test(p.deployment_url) ? p.deployment_url : `https://${p.deployment_url}`) : null);

  app.get('/api/projects/:projectId/visits', async (req, res) => {
    const range = visitRange(req.query);
    if (!range) return res.status(400).json({ error: 'Invalid range' });
    const p = await projectFor(req, res);
    if (!p) return;
    const [rows, first] = await Promise.all([
      supabaseAdmin.from('forge_site_visits').select('day, path, source, device, views, visits').eq('project_id', p.id).gte('day', range.from).lte('day', range.to).limit(20000),
      supabaseAdmin.from('forge_site_visits').select('day').eq('project_id', p.id).order('day', { ascending: true }).limit(1),
    ]);
    if (rows.error || first.error) { logSitio('[visits] read error:', (rows.error ?? first.error).message); return res.status(500).json({ error: 'Could not read visits' }); }
    res.json({ ...range, since: first.data?.[0]?.day ?? null, countOn: p.count_visits === true, published: Boolean(p.deployment_url), ...summarizeVisits(rows.data ?? [], range) });
  });

  app.get('/api/projects/:projectId/lighthouse', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const { data } = await supabaseAdmin.from('forge_analytics').select(SCORE_COLS).eq('project_id', p.id).not('perf_score', 'is', null).order('created_at', { ascending: false }).limit(1);
    res.json({ url: siteUrl(p), last: data?.[0] ?? null });
  });

  app.post('/api/projects/:projectId/lighthouse', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const url = siteUrl(p);
    if (!url) return res.status(409).json({ error: 'Not published', code: 'NOT_PUBLISHED' });
    if (!lighthouseLimit(p.id)) return res.status(429).json({ error: 'Too many audits', code: 'LIMIT' });
    const strategy = req.body?.strategy === 'desktop' ? 'desktop' : 'mobile';
    const key = pageSpeedKey();
    const psi = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}`
      + '&category=performance&category=accessibility&category=best-practices&category=seo' + (key ? `&key=${encodeURIComponent(key)}` : '');
    let r;
    try { r = await fetchImpl(psi, { signal: AbortSignal.timeout(100_000) }); } catch { return res.status(504).json({ error: 'Google did not answer', code: 'TIMEOUT' }); }
    if (r.status === 429) return res.status(503).json({ error: 'Google quota', code: 'QUOTA' });
    const body = await r.json().catch(() => null);
    // La explicación de Google va al registro (recortada, sin la llave): sin ella un 400 no dice nada.
    const why = () => String(body?.error?.message ?? body?.lighthouseResult?.runtimeError?.message ?? 'sin detalle').split(key || '\0').join('***').slice(0, 300);
    if (!r.ok) { logSitio(`[lighthouse] PageSpeed ${r.status} for ${p.id}: ${why()}`); return res.status(502).json({ error: 'Google could not audit the site', code: 'PSI_ERROR' }); }
    const scores = psiScores(body);
    if (scores.perf_score === null) { logSitio(`[lighthouse] PageSpeed sin calificación for ${p.id}: ${why()}`); return res.status(502).json({ error: 'Google could not audit the site', code: 'PSI_ERROR' }); }
    const { error } = await supabaseAdmin.from('forge_analytics').upsert({ project_id: p.id, date: mxToday(), ...scores, created_at: new Date().toISOString() }, { onConflict: 'project_id,date' });
    if (error) logSitio('[lighthouse] save error:', error.message);
    res.json({ url, ...scores, created_at: new Date().toISOString() });
  });
}
