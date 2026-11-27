// B7a (2026-11-27): contador de visitas de los sitios importados. Sin cookies y sin guardar la IP (el tope por IP vive solo en memoria).
// El <script> se agrega SOLO al publicar (nunca en la vista previa ni en la copia del cliente); cada página vista manda un aviso
// a /api/public/site/:id/visit y la base suma +1 en una sola consulta (función forge_count_visit, migración 20240161).

/** El <script> que va en cada .html publicado. Menos de 1 KB. Manda solo: página, de dónde viene (dominio, sin la URL completa) y si la visita es nueva. */
export function visitTag(projectId, appUrl) {
  const url = `${String(appUrl).replace(/\/+$/, '')}/api/public/site/${projectId}/visit`;
  return `<script data-wyrd-visits>(function(){try{var n=1;try{n=sessionStorage.getItem('wyrd_v')?0:1;sessionStorage.setItem('wyrd_v','1')}catch(e){}`
    + `var r='';try{r=document.referrer?new URL(document.referrer).host:'';if(r===location.host)r='@'}catch(e){}`
    + `var b=JSON.stringify({p:location.pathname,r:r,n:n});`
    + `if(!(navigator.sendBeacon&&navigator.sendBeacon(${JSON.stringify(url)},b)))fetch(${JSON.stringify(url)},{method:'POST',body:b,keepalive:true,mode:'no-cors'})}catch(e){}})();</script>`;
}

/** Mete el contador antes del último </body> (o al final si no hay). */
export function injectVisitTag(html, tag) {
  const i = html.toLowerCase().lastIndexOf('</body>');
  return i < 0 ? html + tag : html.slice(0, i) + tag + html.slice(i);
}

const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|yandex|baidu|brave)\./;
const SOCIAL = /(^|\.)(facebook|fb|instagram|t|twitter|x|tiktok|linkedin|lnkd|whatsapp|wa|youtube|youtu|pinterest|reddit|threads|telegram)\.(com|me|co|net|be|in|org)$/;
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl|wget/i;

export function sourceOf(host) {
  const h = String(host ?? '').toLowerCase();
  if (h === '@') return 'internal';
  if (!h) return 'direct';
  if (SEARCH.test(h)) return 'search';
  if (SOCIAL.test(h)) return 'social';
  return 'other';
}

export const deviceOf = (ua) => (/Mobi|Android|iPhone|iPod/i.test(String(ua ?? '')) ? 'mobile' : 'desktop');

/** `/x/index.html` → `/x/`; sin barra al inicio o muy larga → null. */
export function cleanPath(p) {
  if (typeof p !== 'string' || !p.startsWith('/') || p.length > 200) return null;
  try { p = decodeURI(p); } catch { /* se queda como vino */ }
  return p.replace(/\/index\.html$/i, '/');
}

/** Cuerpo del aviso (texto JSON) + User-Agent → datos a contar, o null si no se cuenta (cuerpo malo o robot). */
export function parseVisit(raw, ua) {
  if (BOT.test(String(ua ?? ''))) return null;
  let b;
  try { b = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  if (!b || typeof b !== 'object') return null;
  const path = cleanPath(b.p);
  if (!path) return null;
  return { path, source: sourceOf(typeof b.r === 'string' ? b.r.slice(0, 120) : ''), device: deviceOf(ua), isNew: b.n === 1 };
}

// ---------------------------------------------------------------------------
// B7b: lectura para la pestaña Analíticas.
// ---------------------------------------------------------------------------
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
export const mxToday = (now = new Date()) => new Date(now.getTime() - 6 * 3600_000).toISOString().slice(0, 10);   // CDMX (UTC−6, sin horario de verano)
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** ?from&to → { from, to } válido (por defecto los últimos 30 días), o null si no cuadra o pasa de 366 días. */
export function visitRange(q, today = mxToday()) {
  const to = q?.to ?? today;
  const from = q?.from ?? addDays(to, -29);
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || from > to) return null;
  return (Date.parse(to) - Date.parse(from)) / 86400_000 >= MAX_DAYS ? null : { from, to };
}

/** Filas de forge_site_visits → totales, días (con ceros), páginas (más vistas primero, 50 máx.), origen y aparato (por visitas nuevas). */
export function summarizeVisits(rows, { from, to }) {
  const totals = { visits: 0, views: 0 };
  const byDay = new Map();
  const byPath = new Map();
  const sources = { direct: 0, search: 0, social: 0, other: 0 };
  const devices = { mobile: 0, desktop: 0 };
  for (const r of rows) {
    totals.visits += r.visits; totals.views += r.views;
    const d = byDay.get(r.day) ?? { visits: 0, views: 0 }; d.visits += r.visits; d.views += r.views; byDay.set(r.day, d);
    const p = byPath.get(r.path) ?? { path: r.path, visits: 0, views: 0 }; p.visits += r.visits; p.views += r.views; byPath.set(r.path, p);
    if (r.source in sources) sources[r.source] += r.visits;
    if (r.device in devices) devices[r.device] += r.visits;
  }
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push({ day: d, ...(byDay.get(d) ?? { visits: 0, views: 0 }) });
  const pages = [...byPath.values()].sort((a, b) => b.views - a.views || a.path.localeCompare(b.path)).slice(0, 50);
  return { totals, days, pages, sources, devices };
}

/** Respuesta de PageSpeed Insights → calificaciones (mismas columnas que forge_analytics). */
export function psiScores(data) {
  const cats = data?.lighthouseResult?.categories ?? {};
  const audits = data?.lighthouseResult?.audits ?? {};
  const pct = (c) => (typeof c?.score === 'number' ? Math.round(c.score * 100) : null);
  const ms = (a) => (typeof a?.numericValue === 'number' ? Math.round(a.numericValue) : null);
  const cls = audits['cumulative-layout-shift']?.numericValue;
  return {
    perf_score: pct(cats.performance), a11y_score: pct(cats.accessibility), best_practices_score: pct(cats['best-practices']), seo_score: pct(cats.seo),
    lcp_ms: ms(audits['largest-contentful-paint']), tbt_ms: ms(audits['total-blocking-time']), cls: typeof cls === 'number' ? Math.round(cls * 10000) / 10000 : null, ttfb_ms: ms(audits['server-response-time']),
  };
}
