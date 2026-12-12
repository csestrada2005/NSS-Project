// B7b (2026-11-27): pestaña Analíticas de los sitios importados. Lee por el servidor (no directo a la base): la ve el dueño y todo el equipo
// (isTeamRole), un cliente no. Lighthouse corre aquí y audita SOLO la dirección publicada que dice la base (antes: función de Supabase que
// aceptaba cualquier dirección y cualquier proyecto). Llave opcional PAGESPEED_API_KEY (sin ella, la cuota compartida de Google).
import { isTeamRole } from '../aiGuard.js';
import { createLimiter } from '../formInbox.js';
import { fillVisits, overviewRange, psiScores, visitRange } from '../siteVisits.js';
import { psiIssues } from '../../src/utils/perfAudit.js';
import { readPerfIgnored } from '../staticPerf.js';
import { connectStep, searchConsoleClient, serviceAccount, userAuthUrl } from '../searchConsole.js';
import { signState } from '../googleConnector.js';

const SCORE_COLS = 'perf_score, a11y_score, best_practices_score, seo_score, lcp_ms, tbt_ms, cls, ttfb_ms, measured_at';

export function registerAnaliticas(app, deps) {
  // Cada intento espera hasta 8 min (Samuel: con 4 a celular se le acababa el tiempo). B9b-2: hasta 4 intentos por tipo y 16 min en total;
  // «midiendo» de más de 20 min = Render se reinició.
  const { supabaseAdmin, logSitio, requirePlatformAdmin, ENCRYPTION_SECRET, googleClientId, googleConfigured, googleRedirectUri, pageSpeedKey = () => process.env.PAGESPEED_API_KEY, fetchImpl = fetch, psiTimeoutMs = { mobile: 480_000, desktop: 480_000 },
    psiWindowMs = 16 * 60_000, maxTries = 4, retryPauseMs = 15_000, minAttemptMs = 30_000, staleMs = 20 * 60_000,
    searchConsole = () => { const sa = serviceAccount(); return sa ? searchConsoleClient({ sa, fetchImpl }) : null; } } = deps;
  const lighthouseLimit = createLimiter(10);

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
  const siteUrl = (p) => (p.deployment_url ? (/^https?:\/\//.test(p.deployment_url) ? p.deployment_url : `https://${p.deployment_url}`) : null);

  app.get('/api/projects/:projectId/visits', async (req, res) => {
    const range = visitRange(req.query);
    if (!range) return res.status(400).json({ error: 'Invalid range' });
    const p = await projectFor(req, res);
    if (!p) return;
    // La base suma (forge_visits_summary): traer renglones se cortaba en 1,000 (tope de Supabase por consulta).
    const { data: agg, error } = await supabaseAdmin.rpc('forge_visits_summary', { p_project: p.id, p_from: range.from, p_to: range.to });
    if (error) { logSitio('[visits] read error:', error.message); return res.status(500).json({ error: 'Could not read visits' }); }
    res.json({ ...range, since: agg?.since ?? null, countOn: p.count_visits === true, published: Boolean(p.deployment_url), ...fillVisits(agg, range) });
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

  async function attempt(p, url, strategy, ms) {
    const key = pageSpeedKey();
    const psi = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}`
      + '&category=performance&category=accessibility&category=best-practices&category=seo&locale=es' + (key ? `&key=${encodeURIComponent(key)}` : '');
    let r;
    try { r = await fetchImpl(psi, { signal: AbortSignal.timeout(ms) }); } catch { return { code: 'TIMEOUT' }; }
    if (r.status === 429) return { code: 'QUOTA' };
    const body = await r.json().catch(() => null);
    // La explicación de Google va al registro (recortada, sin la llave): sin ella un 400 no dice nada.
    const why = () => String(body?.error?.message ?? body?.lighthouseResult?.runtimeError?.message ?? 'sin detalle').split(key || '\0').join('***').slice(0, 300);
    // NO_FCP = la página no mostró nada a tiempo (sitio pesado): se le dice al usuario con palabras propias.
    const code = /NO_FCP/.test(why()) ? 'NO_FCP' : 'PSI_ERROR';
    if (!r.ok) { logSitio(`[lighthouse] PageSpeed ${r.status} (${strategy}) for ${p.id}: ${why()}`); return { code }; }
    const scores = psiScores(body);
    if (scores.perf_score === null) { logSitio(`[lighthouse] PageSpeed sin calificación (${strategy}) for ${p.id}: ${why()}`); return { code }; }
    return { scores, issues: psiIssues(body) };   // B9b: también lo que Google marcó
  }

  // B7c-2 / B9b-2: Google falla a ratos con el mismo sitio (NO_FCP, «Something went wrong», 502, se tarda). El primer intento de los dos
  // tipos va a la vez; lo que salga se guarda ya. Lo que falló se reintenta de uno en uno (no a la vez), con una pausa, hasta 4 intentos
  // por tipo mientras queden ≥ 30 s de los 16 min. La cuota no se reintenta.
  const RETRY = ['PSI_ERROR', 'NO_FCP', 'TIMEOUT'];
  async function runBoth(p, url) {
    const deadline = Date.now() + psiWindowMs;
    const tryOnce = (s) => attempt(p, url, s, Math.max(1, Math.min(psiTimeoutMs[s], deadline - Date.now()))).catch(() => ({ code: 'PSI_ERROR' }));
    const save = async (strategy, out, tries) => {
      const patch = out.scores ? { status: 'done', error_code: null, ...out.scores, issues: out.issues, measured_at: new Date().toISOString() } : { status: 'failed', error_code: out.code };
      const { error } = await supabaseAdmin.from('forge_lighthouse').update(patch).eq('project_id', p.id).eq('strategy', strategy);
      if (error) logSitio('[lighthouse] save error:', error.message);
      if (tries > 1) console.log(`[lighthouse] project=${p.id.slice(0, 8)} ${strategy} tries=${tries} result=${out.scores ? 'done' : out.code}`);
    };
    const first = await Promise.all(STRATEGIES.map(async (s) => [s, await tryOnce(s)]));
    const again = [];
    for (const [s, out] of first) { if (out.scores || !RETRY.includes(out.code)) await save(s, out, 1); else again.push([s, out]); }
    for (const [s, firstOut] of again) {
      let out = firstOut;
      let tries = 1;
      while (tries < maxTries && RETRY.includes(out.code) && deadline - Date.now() - retryPauseMs >= minAttemptMs) {
        await new Promise((ok) => setTimeout(ok, retryPauseMs));
        out = await tryOnce(s);
        tries += 1;
      }
      await save(s, out, tries);
    }
  }

  app.get('/api/projects/:projectId/lighthouse', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const [url, { data, error }, perfIgnored] = await Promise.all([auditUrl(p), supabaseAdmin.from('forge_lighthouse').select(`strategy, status, error_code, started_at, issues, ${SCORE_COLS}`).eq('project_id', p.id), readPerfIgnored(supabaseAdmin, p.id)]);
    if (error) { logSitio('[lighthouse] read error:', error.message); return res.status(500).json({ error: 'Could not read audits' }); }
    const out = { url, lastDeployedAt: p.last_deployed_at ?? null, perfIgnored };   // PI1: perfIgnored = lo que la IA decidió no arreglar. B9b: publicado después de medir → «mide otra vez»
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

  // PI1: «Dejar de ignorar» un punto de rendimiento (vuelve a la lista y al botón). DB principal, forge_projects.perf_ignored.
  app.delete('/api/projects/:projectId/lighthouse/ignored/:auditId', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const list = await readPerfIgnored(supabaseAdmin, p.id);
    const next = list.filter((x) => x?.id !== req.params.auditId);
    if (next.length === list.length) return res.json({ perfIgnored: list });
    const { error } = await supabaseAdmin.from('forge_projects').update({ perf_ignored: next }).eq('id', p.id);
    if (error) { logSitio('[lighthouse] unignore error:', error.message); return res.status(500).json({ error: 'Could not save' }); }
    res.json({ perfIgnored: next });
  });

  // B7c: resumen de todos los sitios importados, solo admin (decisión de Samuel). Visitas de 30 días contra los 30 anteriores,
  // contador, dirección (dominio activo o Vercel) y la última auditoría de celular y computadora.
  // ANALÍTICAS EN EL PANEL DEL CLIENTE (2026-12-12): el cliente del proyecto o su socio ven, SOLO LEYENDO, las visitas y las últimas
  // calificaciones del sitio ligado a su grupo (crm_project_links; si no, la versión publicada). Nunca miden ni cambian nada.
  // Quien no es cliente de ese grupo recibe 404 (no se revela si existe). Sin sitio ligado: { linked: false }.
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

  app.get('/api/client/groups/:groupId/visits', async (req, res) => {
    const range = visitRange(req.query);
    if (!range) return res.status(400).json({ error: 'Invalid range' });
    const site = await clientSiteFor(req, res);
    if (!site) return;
    const { p } = site;
    if (!p) return res.json({ ...range, linked: false, since: null, countOn: true, published: false, ...fillVisits(null, range) });
    const { data: agg, error } = await supabaseAdmin.rpc('forge_visits_summary', { p_project: p.id, p_from: range.from, p_to: range.to });
    if (error) { logSitio('[client visits] read error:', error.message); return res.status(500).json({ error: 'Could not read visits' }); }
    res.json({ ...range, linked: true, since: agg?.since ?? null, countOn: p.count_visits === true, published: Boolean(p.deployment_url), ...fillVisits(agg, range) });
  });

  app.get('/api/client/groups/:groupId/scores', async (req, res) => {
    const site = await clientSiteFor(req, res);
    if (!site) return;
    if (!site.p) return res.json({ linked: false, mobile: null, desktop: null });
    const { data, error } = await supabaseAdmin.from('forge_lighthouse').select(`strategy, ${SCORE_COLS}`).eq('project_id', site.p.id);
    if (error) { logSitio('[client scores] read error:', error.message); return res.status(500).json({ error: 'Could not read scores' }); }
    // Solo calificaciones ya medidas: un intento en curso o fallido no se le enseña al cliente.
    const pick = (s) => { const r = (data ?? []).find((x) => x.strategy === s && x.measured_at); return r ? { perf: r.perf_score, a11y: r.a11y_score, best: r.best_practices_score, seo: r.seo_score, measuredAt: r.measured_at } : null; };
    res.json({ linked: true, mobile: pick('mobile'), desktop: pick('desktop') });
  });

  app.get('/api/analytics/sites', async (req, res) => {
    if (!(await requirePlatformAdmin(req, res))) return;
    const r = overviewRange();
    // shortcut: hasta 1,000 sitios (tope de Supabase por consulta); paginar cuando haya más.
    const [projects, domains, audits, sums] = await Promise.all([
      supabaseAdmin.from('forge_projects').select('id, name, deployment_url, count_visits').eq('kind', 'static').order('name', { ascending: true }).limit(1000),
      supabaseAdmin.from('forge_domains').select('project_id, domain, created_at').eq('status', 'active').order('created_at', { ascending: true }).limit(1000),
      supabaseAdmin.from('forge_lighthouse').select('project_id, strategy, status, error_code, started_at, perf_score, measured_at').limit(2000),
      supabaseAdmin.rpc('forge_sites_overview', { p_from: r.from, p_mid: r.mid, p_to: r.to }),
    ]);
    const bad = [projects, domains, audits, sums].find((x) => x.error);
    if (bad) { logSitio('[sites] read error:', bad.error.message); return res.status(500).json({ error: 'Could not read sites' }); }
    const domainOf = new Map();
    for (const d of domains.data ?? []) if (!domainOf.has(d.project_id)) domainOf.set(d.project_id, d.domain);
    const sumOf = new Map((sums.data ?? []).map((x) => [x.project_id, x]));
    const audit = (id, strategy) => {
      const a = (audits.data ?? []).find((x) => x.project_id === id && x.strategy === strategy);
      if (!a) return null;
      const { project_id: _p, strategy: _s, started_at: _t, ...rest } = isStale(a) ? { ...a, status: 'failed', error_code: 'TIMEOUT' } : a;
      return rest;
    };
    const sites = (projects.data ?? []).map((p) => {
      const n = sumOf.get(p.id);
      return {
        id: p.id, name: p.name,
        url: domainOf.has(p.id) ? `https://${domainOf.get(p.id)}` : siteUrl(p),
        published: Boolean(p.deployment_url), countOn: p.count_visits === true,
        visits: n?.visits ?? 0, views: n?.views ?? 0, prevVisits: n?.prev_visits ?? 0, prevViews: n?.prev_views ?? 0,
        mobile: audit(p.id, 'mobile'), desktop: audit(p.id, 'desktop'),
      };
    });
    res.json({ from: r.mid, to: r.to, sites });
  });

  // B9c: Search Console a nombre de la cuenta de servicio de Nebu. Lo guardado vive en forge_projects.search_console (migración 20240165).
  const scUrl = async (p) => { const u = await auditUrl(p); return u ? u.replace(/\/*$/, '/') : null; };
  // B9c-3: cada quien ve solo su «ya está en tu Search Console»; el mapa de todos no sale al navegador.
  const scView = (s, uid) => { if (!s) return null; const { mine, ...rest } = s; return { ...rest, mineEmail: mine?.[uid]?.email ?? null }; };
  async function scRead(p) {
    const [{ data, error }, { data: sm }] = await Promise.all([
      supabaseAdmin.from('forge_projects').select('search_console').eq('id', p.id).maybeSingle(),
      supabaseAdmin.from('forge_site_files').select('path').eq('project_id', p.id).eq('path', 'sitemap.xml').limit(1),
    ]);
    return error ? null : { state: data?.search_console ?? null, hasSitemap: (sm ?? []).length > 0 };
  }
  app.get('/api/projects/:projectId/search-console', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    const r = await scRead(p);
    if (!r) return res.status(500).json({ error: 'Could not read project' });
    const url = await scUrl(p);
    res.json({ configured: Boolean(searchConsole()), url, hasSitemap: r.hasSitemap, state: r.state?.site === url ? scView(r.state, req.userId) : null, moved: !!r.state && r.state.site !== url });
  });
  app.post('/api/projects/:projectId/search-console', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    if (p.kind !== 'static') return res.status(400).json({ error: 'Only imported sites' });
    const client = searchConsole();
    if (!client) return res.status(503).json({ error: 'NOT_CONFIGURED' });
    const url = await scUrl(p);
    if (!url) return res.status(400).json({ error: 'NOT_PUBLISHED' });
    const r = await scRead(p);
    if (!r) return res.status(500).json({ error: 'Could not read project' });
    let next;
    try { next = await connectStep({ client, url, state: r.state, lastDeployedAt: p.last_deployed_at, hasSitemap: r.hasSitemap }); }
    catch (e) { logSitio(`[search-console] ${p.id}: ${e?.message ?? e}`); return res.status(502).json({ error: 'GOOGLE' }); }
    if (next.error) logSitio(`[search-console] ${p.id} ${next.status}: ${next.error}`);
    const { error } = await supabaseAdmin.from('forge_projects').update({ search_console: next }).eq('id', p.id);
    if (error) return res.status(500).json({ error: 'Could not save' });
    res.json({ url, hasSitemap: r.hasSitemap, state: scView(next, req.userId) });
  });
  // B9c-2: la dirección del permiso de Google para «Agregarlo a mi Search Console». El regreso lo atiende /api/google/callback.
  app.post('/api/projects/:projectId/search-console/mine', async (req, res) => {
    const p = await projectFor(req, res);
    if (!p) return;
    if (!searchConsole() || !googleConfigured?.()) return res.status(503).json({ error: 'NOT_CONFIGURED' });
    const url = await scUrl(p);
    const r = await scRead(p);
    if (!url || r?.state?.site !== url || r.state.status !== 'connected') return res.status(400).json({ error: 'NOT_CONNECTED' });
    const state = signState(ENCRYPTION_SECRET, { uid: req.userId, returnTo: req.body?.returnTo, gsc: url, gp: p.id });
    res.json({ url: userAuthUrl({ clientId: googleClientId(), redirectUri: googleRedirectUri(), state }) });
  });
  app.post('/api/projects/:projectId/search-console/owner', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return res.status(400).json({ error: 'BAD_EMAIL' });
    const p = await projectFor(req, res);
    if (!p) return;
    const client = searchConsole();
    if (!client) return res.status(503).json({ error: 'NOT_CONFIGURED' });
    const url = await scUrl(p);
    const r = await scRead(p);
    if (!url || r?.state?.site !== url || r.state.status !== 'connected') return res.status(400).json({ error: 'NOT_CONNECTED' });
    try {
      const o = await client.addOwner(url, email);
      if (!o.ok) { logSitio(`[search-console] owner ${p.id}: ${o.why}`); return res.status(400).json({ error: 'GOOGLE', why: o.why }); }
      res.json({ ok: true, owners: o.body?.owners ?? [] });
    } catch (e) { logSitio(`[search-console] owner ${p.id}: ${e?.message ?? e}`); res.status(502).json({ error: 'GOOGLE' }); }
  });
}
