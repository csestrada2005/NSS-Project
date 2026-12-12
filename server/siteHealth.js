// ---------------------------------------------------------------------------
// WN9 (2026-12-01): vigilante de sitios importados publicados. Una vez al día (y con «Revisar ahora» en Ajustes → Publicar) revisa
// que cada sitio siga respondiendo y que su configuración siga completa. Avisa SOLO cuando un sitio cambia de estado.
// Solo pide direcciones guardadas por Wyrd (deployment_url y dominios activos); nunca manda un formulario ni llama a un modelo.
// Con dominio propio activo la dirección *.vercel.app se retiró a propósito (V2, server/vercelAddress.js): no se revisa.
// No importa módulos del CRM: deja notificaciones; la regla del Analista lee forge_site_health por su lado.
// ---------------------------------------------------------------------------
import tls from 'node:tls';
import { registerClock, mexicoClock } from './clock.js';
import { selectAll } from './selectAll.js';

export const HEALTH = { TIMEOUT_MS: 10_000, MAX_PAGES: 20, CERT_DAYS: 14, START_HOUR: 6, GAP_MS: 20 * 3_600_000 };
const DAY = 86_400_000;
const USES = {
  form: /\/api\/public\/form\//,
  agenda: /\/api\/public\/site\/[^/\s'"`]+\/(booking|availability)/,
  ai: /\/api\/public\/site\/[^/\s'"`$]+\/ai\/([A-Za-z0-9_-]+)/g,
};

/** Orígenes a revisar: dominios activos (sin www) y la dirección guardada. Solo https. */
export function healthOrigins(deploymentUrl, domains = []) {
  const out = [];
  const add = (u) => { try { const x = new URL(u); if (x.protocol === 'https:' && !out.includes(x.origin)) out.push(x.origin); } catch { /* no es una dirección */ } };
  for (const d of domains) add(`https://${String(d).replace(/^www\./, '')}`);
  if (deploymentUrl) add(/^https?:\/\//.test(deploymentUrl) ? deploymentUrl : `https://${deploymentUrl}`);
  return out;
}

/** Hasta 20 páginas .html además del inicio (la de error 404 no cuenta). */
export function pagesToCheck(paths) {
  return paths.filter((p) => /\.html?$/i.test(p) && !/^(index|404)\.html?$/i.test(p.replace(/^\/+/, ''))).sort().slice(0, HEALTH.MAX_PAGES);
}

/** Qué servicios llama el código del sitio. */
export function usedServices(code) {
  const ai = [...new Set([...code.matchAll(USES.ai)].map((m) => m[1]))];
  return { form: USES.form.test(code), agenda: USES.agenda.test(code), ai };
}

// Las redirecciones se siguen a mano y solo dentro del mismo sitio (con o sin www): el vercel.json del sitio podría mandar a otra parte.
async function get200(fetchImpl, url) {
  const home = new URL(url).hostname.replace(/^www\./, '');
  try {
    for (let hop = 0; hop < 5; hop += 1) {
      const r = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(HEALTH.TIMEOUT_MS), headers: { 'User-Agent': 'WyrdSiteHealth/1' } });
      r.body?.cancel?.().catch(() => {});
      const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
      if (!loc) return r.status === 200 ? { ok: true } : { ok: false, detail: `respondió ${r.status}` };
      const next = new URL(loc, url);
      if (next.protocol !== 'https:' || next.hostname.replace(/^www\./, '') !== home) return { ok: false, detail: 'redirige fuera del sitio' };
      url = next.toString();
    }
    return { ok: false, detail: 'demasiadas redirecciones' };
  } catch (err) { return { ok: false, detail: err?.name === 'TimeoutError' ? 'no respondió en 10 s' : 'no se pudo conectar' }; }
}

/** Días que le quedan al certificado del dominio. */
export function certDaysLeft(host, connect = tls.connect) {
  return new Promise((resolve) => {
    const s = connect({ host, port: 443, servername: host, timeout: HEALTH.TIMEOUT_MS }, () => {
      const c = s.getPeerCertificate();
      s.end();
      resolve(c?.valid_to ? Math.floor((Date.parse(c.valid_to) - Date.now()) / DAY) : null);
    });
    s.on('timeout', () => { s.destroy(); resolve(null); });
    s.on('error', () => resolve(null));
  });
}

/**
 * Revisa un sitio. Todo lo de afuera entra por `io` (las pruebas lo cambian):
 * { fetchImpl, certDays(host), dbStatus(ref) → 'ACTIVE_HEALTHY'|'GONE' (ya no existe)|'HTTP <código>'|null }. Devuelve { status: 'ok'|'fail', checks: [{ id, label, ok, detail }] }.
 */
export async function checkSite({ project, domains, paths, code, hasDest, googleOn, aiNames }, io) {
  const checks = [];
  const put = (id, label, r) => checks.push({ id, label, ok: r.ok, ...(r.detail ? { detail: r.detail } : {}) });
  const origins = healthOrigins(project.deployment_url, domains);
  for (const o of origins) put(`home:${o}`, `Inicio en ${new URL(o).host}`, await get200(io.fetchImpl, `${o}/`));
  const main = origins[0];
  if (main) {
    const bad = [];
    const pages = pagesToCheck(paths);
    for (const p of pages) { const r = await get200(io.fetchImpl, `${main}/${p.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`); if (!r.ok) bad.push(`${p} (${r.detail})`); }
    if (pages.length) put('pages', `${pages.length} página(s) más`, bad.length ? { ok: false, detail: bad.join(', ') } : { ok: true });
  }
  for (const d of domains) {
    const host = String(d).replace(/^www\./, '');
    const left = await io.certDays(host);
    put(`cert:${host}`, `Certificado de ${host}`, left === null ? { ok: false, detail: 'no se pudo leer' } : left < HEALTH.CERT_DAYS ? { ok: false, detail: `vence en ${left} día(s)` } : { ok: true, detail: `vence en ${left} días` });
  }
  if (project.supabase_project_ref) {
    const st = await io.dbStatus(project.supabase_project_ref).catch(() => null);
    // Decisión B (Samuel): una base que ya no existe en Supabase cuenta como «sin base» (el sitio dejó de usarla).
    if (st !== 'GONE') put('db', 'Base de datos', st === 'ACTIVE_HEALTHY' ? { ok: true } : { ok: false, detail: !st ? 'no se pudo leer el estado' : /^HTTP /.test(st) ? `Supabase respondió ${st.slice(5)}` : `estado ${st}` });
  }
  const uses = usedServices(code);
  if (uses.form) put('form', 'Formularios', hasDest || googleOn ? { ok: true } : { ok: false, detail: 'sin correo de destino ni Google conectado' });
  if (uses.agenda) put('agenda', 'Agenda', googleOn ? { ok: true } : { ok: false, detail: 'Google no está conectado' });
  if (uses.ai.length) { const miss = uses.ai.filter((n) => !aiNames.includes(n)); put('ai', 'IA del sitio', miss.length ? { ok: false, detail: `no existe: ${miss.join(', ')}` } : { ok: true }); }
  if (!origins.length) put('address', 'Dirección publicada', { ok: false, detail: 'no hay dirección guardada' });
  return { status: checks.every((c) => c.ok) ? 'ok' : 'fail', checks };
}

/** ¿Hay que avisar? Solo al cambiar; la primera revisión avisa si ya sale con falla (decisión 3A). */
export const shouldNotify = (prev, next) => (prev ? prev !== next : next === 'fail');

/** Lee lo de un proyecto, lo revisa, guarda y avisa si cambió. */
export async function runOne(db, project, io, now = new Date()) {
  const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
  const [doms, files, dest, ais, prev] = await Promise.all([
    q(db.from('forge_domains').select('domain').eq('project_id', project.id).eq('status', 'active').order('created_at', { ascending: true })),
    q(selectAll(() => db.from('forge_files').select('path, content').eq('project_id', project.id))),
    q(db.from('forge_form_destinations').select('email').eq('project_id', project.id).maybeSingle()),
    q(db.from('forge_site_ai').select('name').eq('project_id', project.id)),
    q(db.from('forge_site_health').select('status').eq('project_id', project.id).maybeSingle()),
  ]);
  const { data: g } = await db.from('google_connections').select('status').eq('user_id', project.user_id).maybeSingle();
  const code = (files ?? []).filter((f) => /\.(html?|m?js)$/i.test(f.path)).map((f) => f.content ?? '').join('\n');
  const result = await checkSite({ project, domains: (doms ?? []).map((d) => d.domain), paths: (files ?? []).map((f) => f.path), code,
    hasDest: Boolean(dest?.email), googleOn: g?.status === 'connected', aiNames: (ais ?? []).map((a) => a.name) }, io);
  const at = now.toISOString();
  const changed = shouldNotify(prev?.status ?? null, result.status);
  await q(db.from('forge_site_health').upsert({ project_id: project.id, status: result.status, checks: result.checks, checked_at: at, ...(changed || !prev ? { changed_at: at } : {}) }));
  if (changed) {
    const admins = await q(db.from('profiles').select('id').eq('role', 'admin'));
    const to = [...new Set([project.user_id, ...(admins ?? []).map((a) => a.id)].filter(Boolean))];
    const bad = result.checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`);
    const note = result.status === 'fail'
      ? { title: `El sitio «${project.name}» dejó de responder bien`, body: bad.slice(0, 3).join(' · ') }
      : { title: `El sitio «${project.name}» volvió a funcionar`, body: 'La última revisión salió bien.' };
    const { error } = await db.from('notifications').insert(to.map((user_id) => ({ user_id, type: 'site_health', ...note, payload: { project_id: project.id, status: result.status }, read: false })));
    if (error) console.error('[site-health] no se pudo avisar:', error.message);
  }
  return { status: result.status, checks: result.checks, checked_at: at, notified: changed };
}

/** Lo de afuera de verdad: fetch, TLS y la API de gestión de Supabase (solo lectura del estado). */
export function realIo(mgmtToken, fetchImpl = fetch) {
  return {
    fetchImpl,
    certDays: (host) => certDaysLeft(host),
    dbStatus: async (ref) => {
      if (!mgmtToken) return null;
      const r = await fetchImpl(`https://api.supabase.com/v1/projects/${encodeURIComponent(ref)}`, { headers: { Authorization: `Bearer ${mgmtToken}` }, signal: AbortSignal.timeout(HEALTH.TIMEOUT_MS) });
      if (r.status === 404) return 'GONE';
      return r.ok ? (await r.json()).status ?? null : `HTTP ${r.status}`;
    },
  };
}

const PROJECT_COLS = 'id, user_id, name, deployment_url, supabase_project_ref';

/** La corrida diaria: sitios importados publicados que no se revisaron en las últimas 20 h, uno tras otro. */
export async function runAll(db, io, now = new Date()) {
  const { data: ps, error } = await db.from('forge_projects').select(PROJECT_COLS).eq('kind', 'static').not('deployment_url', 'is', null);
  if (error) throw new Error(error.message);
  const { data: done } = await db.from('forge_site_health').select('project_id, checked_at');
  const recent = new Set((done ?? []).filter((r) => now - Date.parse(r.checked_at) < HEALTH.GAP_MS).map((r) => r.project_id));
  const out = { checked: 0, fail: 0, notified: 0, errors: 0 };
  for (const p of ps ?? []) {
    if (recent.has(p.id)) continue;
    try { const r = await runOne(db, p, io, now); out.checked += 1; if (r.status === 'fail') out.fail += 1; if (r.notified) out.notified += 1; }
    catch (err) { out.errors += 1; console.error(`[site-health] ${p.id}:`, err?.message ?? err); }
  }
  return out;
}

export function startSiteHealth({ db, mgmtToken }) {
  const io = realIo(mgmtToken);
  return registerClock({ name: 'site-health', everyMs: 10 * 60_000, run: async () => {
    if (mexicoClock().hour < HEALTH.START_HOUR) return;
    const out = await runAll(db, io);
    if (out.checked || out.errors) console.log(`[site-health] ${JSON.stringify(out)}`);
  } });
}

/** Rutas: leer la última revisión y «Revisar ahora» (solo el sitio abierto; dueño o equipo vía requireProjectOwnership). */
export function registerSiteHealth(app, { db, requireProjectOwnership, mgmtToken }) {
  const io = realIo(mgmtToken);
  const running = new Set();
  app.get('/api/projects/:projectId/site-health', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!db) return res.json({ health: null });
    const { data, error } = await db.from('forge_site_health').select('status, checks, checked_at, changed_at').eq('project_id', projectId).maybeSingle();
    if (error) return res.status(503).json({ error: 'Falta aplicar la migración 20240170.' });
    res.json({ health: data ?? null });
  });
  app.post('/api/projects/:projectId/site-health/run', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!db) return res.status(503).json({ error: 'Sin base.' });
    if (running.has(projectId)) return res.status(409).json({ error: 'Ya se está revisando.' });
    const { data: p } = await db.from('forge_projects').select(`${PROJECT_COLS}, kind`).eq('id', projectId).maybeSingle();
    if (p?.kind !== 'static' || !p.deployment_url) return res.status(400).json({ error: 'El sitio aún no está publicado.' });
    running.add(projectId);
    try { const r = await runOne(db, p, io); res.json({ health: { status: r.status, checks: r.checks, checked_at: r.checked_at } }); }
    catch (err) { console.error('[site-health] revisar ahora:', err?.message ?? err); res.status(502).json({ error: 'No se pudo revisar.' }); }
    finally { running.delete(projectId); }
  });
}
