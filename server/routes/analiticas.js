// B7b (2026-11-27): pestaña Analíticas de los sitios importados. Lee por el servidor (no directo a la base): la ve el dueño y todo el equipo
// (isTeamRole), un cliente no. Lighthouse corre aquí y audita SOLO la dirección publicada que dice la base (antes: función de Supabase que
// aceptaba cualquier dirección y cualquier proyecto). Llave opcional PAGESPEED_API_KEY (sin ella, la cuota compartida de Google).
import { isTeamRole } from '../aiGuard.js';
import { createLimiter } from '../formInbox.js';
import { psiScores, summarizeVisits, visitRange } from '../siteVisits.js';

const SCORE_COLS = 'perf_score, a11y_score, best_practices_score, seo_score, lcp_ms, tbt_ms, cls, ttfb_ms, measured_at';

export function registerAnaliticas(app, deps) {
  const { supabaseAdmin, logSitio, pageSpeedKey = () => process.env.PAGESPEED_API_KEY, fetchImpl = fetch, psiTimeoutMs = 240_000, staleMs = 6 * 60_000 } = deps;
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

  // B7b-2: un clic mide celular y computadora a la vez, en segundo plano (Google tarda ~90 s con un sitio normal; antes se cortaba a los 100 s).
  // La fila de forge_lighthouse guarda el intento y las últimas calificaciones buenas; un intento que falla no las borra.
  const STRATEGIES = ['mobile', 'desktop'];
  const running = new Set();   // proyectos midiendo en ESTE proceso (Render corre uno solo)
  const isStale = (r, now = Date.now()) => r.status === 'running' && now - Date.parse(r.started_at) > staleMs;

  /** Dominio conectado y activo; si no hay, la dirección de Vercel. */
  async function auditUrl(p) {
    const { data } = await supabaseAdmin.from('forge_domains').select('domain, created_at').eq('project_id', p.id).eq('status', 'active').order('created_at', { ascending: true }).limit(1);
    return data?.[0]?.domain ? `https://${data[0].domain}` : siteUrl(p);
  }

  async function measure(p, url, strategy) {
    const key = pageSpeedKey();
    const psi = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}`
      + '&category=performance&category=accessibility&category=best-practices&category=seo' + (key ? `&key=${encodeURIComponent(key)}` : '');
    let r;
    try { r = await fetchImpl(psi, { signal: AbortSignal.timeout(psiTimeoutMs) }); } catch { return { code: 'TIMEOUT' }; }
    if (r.status === 429) return { code: 'QUOTA' };
    const body = await r.json().catch(() => null);
    // La explicación de Google va al registro (recortada, sin la llave): sin ella un 400 no dice nada.
    const why = () => String(body?.error?.message ?? body?.lighthouseResult?.runtimeError?.message ?? 'sin detalle').split(key || '\0').join('***').slice(0, 300);
    if (!r.ok) { logSitio(`[lighthouse] PageSpeed ${r.status} (${strategy}) for ${p.id}: ${why()}`); return { code: 'PSI_ERROR' }; }
    const scores = psiScores(body);
    if (scores.perf_score === null) { logSitio(`[lighthouse] PageSpeed sin calificación (${strategy}) for ${p.id}: ${why()}`); return { code: 'PSI_ERROR' }; }
    return { scores };
  }

  async function runBoth(p, url) {
    await Promise.all(STRATEGIES.map(async (strategy) => {
      const out = await measure(p, url, strategy).catch(() => ({ code: 'PSI_ERROR' }));
      const patch = out.scores ? { status: 'done', error_code: null, ...out.scores, measured_at: new Date().toISOString() } : { status: 'failed', error_code: out.code };
      const { error } = await supabaseAdmin.from('forge_lighthouse').update(patch).eq('project_id', p.id).eq('strategy', strategy);
      if (error) logSitio('[lighthouse] save error:', error.message);
    }));
  }

  app.get('/api/projects/:projectId/lighthouse', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const [url, { data, error }] = await Promise.all([auditUrl(p), supabaseAdmin.from('forge_lighthouse').select(`strategy, status, error_code, started_at, ${SCORE_COLS}`).eq('project_id', p.id)]);
    if (error) { logSitio('[lighthouse] read error:', error.message); return res.status(500).json({ error: 'Could not read audits' }); }
    const out = { url };
    for (const s of STRATEGIES) {
      const r = (data ?? []).find((x) => x.strategy === s) ?? null;
      // Render se reinició a media medición: la fila se quedó en «midiendo».
      out[s] = r && isStale(r) ? { ...r, status: 'failed', error_code: 'TIMEOUT' } : r;
    }
    res.json(out);
  });

  app.post('/api/projects/:projectId/lighthouse', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const url = await auditUrl(p);
    if (!url) return res.status(409).json({ error: 'Not published', code: 'NOT_PUBLISHED' });
    if (running.has(p.id)) return res.status(409).json({ error: 'Already measuring', code: 'RUNNING' });
    if (!lighthouseLimit(p.id)) return res.status(429).json({ error: 'Too many audits', code: 'LIMIT' });
    running.add(p.id);
    try {
      const started_at = new Date().toISOString();
      for (const strategy of STRATEGIES) {
        const { error } = await supabaseAdmin.from('forge_lighthouse').upsert({ project_id: p.id, strategy, status: 'running', error_code: null, url, started_at }, { onConflict: 'project_id,strategy' });
        if (error) { logSitio('[lighthouse] start error:', error.message); running.delete(p.id); return res.status(500).json({ error: 'Could not start audit' }); }
      }
    } catch (e) { running.delete(p.id); throw e; }
    res.status(202).json({ url, status: 'running' });
    void runBoth(p, url).catch((e) => logSitio('[lighthouse] run error:', e?.message)).finally(() => running.delete(p.id));
  });
}
