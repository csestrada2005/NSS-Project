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
