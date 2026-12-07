// ---------------------------------------------------------------------------
// seoAudit — B9a «Arreglar SEO» (2026-11-29). Revisa los archivos de un sitio importado contra las guías de Google
// (títulos y descripciones propios por página, canonical absoluto, sitemap/robots, tarjetas para compartir, nombre del sitio,
// textos de imágenes, favicon). Lo usan la pestaña Analíticas (lista, gratis) y el servidor (instrucciones del arreglo).
// No mira meta keywords ni largos «oficiales»: Google no usa los primeros y no tiene los segundos.
// shortcut: lee el <head> con expresiones regulares (sitios estáticos sencillos); si un sitio real engaña al lector, pasar a un parser.
// ---------------------------------------------------------------------------

/** Lo que el botón no arregla solo: se avisa y el dueño decide. */
export const SEO_WARN_ONLY = Object.freeze(['noindex_page', 'favicon_missing', 'favicon_svg', 'canonical_pending', 'sitemap_pending', 'thin_text', 'manifest_missing']);

/** SEO1: menos palabras que esto en el HTML del inicio (sin lo que pone el JavaScript) = Google tiene poco de qué posicionarlo. */
export const THIN_TEXT_WORDS = 250;
// Tipos de schema.org que no describen al negocio: con solo estos, falta la ficha.
const NOT_BUSINESS = new Set(['WebSite', 'WebPage', 'BreadcrumbList', 'ListItem', 'SearchAction', 'ImageObject', 'EntryPoint']);

/** Palabras visibles en el HTML tal como llega (sin scripts, estilos ni lo que agregue el JavaScript). */
export function visibleWords(html) {
  const body = (String(html).match(/<body\b[\s\S]*<\/body>/i) ?? [String(html)])[0]
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');
  return body.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const ldTypes = (html) => (html.match(/<script\b[^>]*ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? [])
  .flatMap((s) => [...s.matchAll(/"@type"\s*:\s*(?:"([^"]+)"|\[([^\]]*)\])/g)].flatMap((m) => m[1] ? [m[1]] : [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1])));

const GENERIC_TITLES = /^(home|inicio|index|untitled|document|página|pagina|page|sin título|new page|mi sitio|my site|website)$/i;
const EXCLUDED = /(^|\/)(vendor|lib|node_modules|wyrd)\//i;

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined) ?? null;
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];
const metaBy = (html, key, value) => tags(html, 'meta').find((m) => (attr(m, key) ?? '').toLowerCase() === value);
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

/** Dirección base con https y sin barra final (null si no hay). */
export function baseUrl(url) {
  const s = String(url ?? '').trim().replace(/\/+$/, '');
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

/** Dirección pública de una página: index.html → «/», carpeta/index.html → «/carpeta/», x.html → «/x.html» (Vercel sin cleanUrls). */
export function pageUrl(base, path) {
  if (path === 'index.html') return `${base}/`;
  if (path.endsWith('/index.html')) return `${base}/${path.slice(0, -'index.html'.length)}`;
  return `${base}/${path}`;
}

/** Páginas que cuentan para SEO: .html publicables, sin el 404 ni carpetas de librerías. */
export const seoPages = (paths) => paths.filter((p) => /\.html?$/i.test(p) && !EXCLUDED.test(p) && !/(^|\/)404\.html?$/i.test(p)).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));

const isNoindex = (html) => ['robots', 'googlebot'].some((n) => /\bnoindex\b/i.test(attr(metaBy(html, 'name', n) ?? '', 'content') ?? ''));

/** robots.txt que bloquea todo el sitio para todos (User-agent: * con Disallow: /). */
export function robotsBlocksAll(text) {
  let star = false;
  let inGroup = false;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [, k, v] = m;
    if (/^user-agent$/i.test(k)) { if (!inGroup) star = false; inGroup = true; if (v.trim() === '*') star = true; continue; }
    inGroup = false;
    if (star && /^disallow$/i.test(k) && v.trim() === '/') return true;
  }
  return false;
}

/** robots.txt recomendado: deja entrar a todos y dice dónde está el sitemap. */
export const robotsTxt = (base) => `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`;

/** sitemap.xml con direcciones absolutas (sin priority/changefreq, que Google ignora, ni lastmod, que no sabríamos con certeza). */
export function sitemapXml(urls) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
}

const sitemapLocs = (xml) => [...String(xml ?? '').matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((m) => decode(m[1]));

/**
 * @param {Map<string,string> | Iterable<[string,string]>} files  ruta → texto (los binarios no hacen falta)
 * @param {string | null} siteUrl  dirección publicada (dominio activo o Vercel); null = sin publicar
 * @returns {{ base: string|null, site: string[], pages: { path: string, url: string|null, issues: string[], imgs: number, words?: number }[], fixable: number, warnings: number }}
 */
export function auditSeo(files, siteUrl) {
  const map = files instanceof Map ? files : new Map(files);
  const base = baseUrl(siteUrl);
  const paths = seoPages([...map.keys()]);
  const indexable = [];
  const pages = paths.map((path) => {
    const html = map.get(path) ?? '';
    const issues = [];
    const home = path === 'index.html';
    const noindex = isNoindex(html);
    if (noindex) issues.push(home ? 'noindex_home' : 'noindex_page');
    if (!noindex || home) indexable.push(path);

    const title = decode(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
    if (!title) issues.push('title_missing');
    else if (GENERIC_TITLES.test(title) || title.length < 15) issues.push('title_weak');
    const desc = decode(attr(metaBy(html, 'name', 'description') ?? '', 'content') ?? '');
    if (!desc) issues.push('desc_missing');
    else if (desc.length < 50) issues.push('desc_weak');
    if (!attr(tags(html, 'html')[0] ?? '', 'lang')) issues.push('lang_missing');

    const url = base ? pageUrl(base, path) : null;
    const canon = tags(html, 'link').find((l) => /(^|\s)canonical(\s|$)/i.test(attr(l, 'rel') ?? ''));
    if (!url) issues.push('canonical_pending');
    else if (!canon) issues.push('canonical_missing');
    else if (attr(canon, 'href') !== url) issues.push('canonical_wrong');

    const og = (p) => decode(attr(metaBy(html, 'property', p) ?? '', 'content') ?? '');
    if (['og:title', 'og:description', 'og:type'].some((p) => !og(p)) || (url && og('og:url') !== url)) issues.push('share_missing');
    if (!metaBy(html, 'name', 'twitter:card')) issues.push('twitter_missing');

    const imgs = tags(html, 'img').filter((t) => attr(t, 'alt') === null).length;   // alt="" es válido (imagen decorativa)
    if (imgs) issues.push('img_alt');

    let words;
    if (home) {
      if (!tags(html, 'script').some((s) => /ld\+json/i.test(attr(s, 'type') ?? '')) || !/"@type"\s*:\s*"WebSite"/.test(html)) issues.push('site_name_missing');
      if (!ldTypes(html).some((t) => !NOT_BUSINESS.has(t))) issues.push('business_missing');
      words = visibleWords(html);
      if (words < THIN_TEXT_WORDS) issues.push('thin_text');
      if (!tags(html, 'link').some((l) => /(^|\s)manifest(\s|$)/i.test(attr(l, 'rel') ?? ''))) issues.push('manifest_missing');
      const icon = tags(html, 'link').find((l) => /(^|\s)(icon|apple-touch-icon)(\s|$)/i.test(attr(l, 'rel') ?? ''));
      const href = icon ? attr(icon, 'href') ?? '' : '';
      if (!icon) issues.push('favicon_missing');
      else if (/^data:image\/svg|\.svg(\?|$)/i.test(href)) issues.push('favicon_svg');
    }
    return { path, url, issues, imgs, words, title, desc };
  });

  // Títulos y descripciones repetidos entre páginas: Google dice que no ayudan.
  for (const key of ['title', 'desc']) {
    const seen = new Map();
    for (const p of pages) if (p[key]) seen.set(p[key].toLowerCase(), (seen.get(p[key].toLowerCase()) ?? 0) + 1);
    for (const p of pages) if (p[key] && seen.get(p[key].toLowerCase()) > 1 && !p.issues.includes(`${key}_weak`)) p.issues.push(`${key}_duplicate`);
  }

  const site = [];
  // La página de error no debe salir en Google (si el servidor la entrega con 200, Google la toma por una página más).
  const notFound = [...map.keys()].find((p) => /^404\.html?$/i.test(p));
  if (notFound && !isNoindex(map.get(notFound) ?? '')) site.push('notfound_index');
  const robots = map.get('robots.txt');
  if (robots === undefined) site.push('robots_missing');
  else if (robotsBlocksAll(robots)) site.push('robots_blocks_all');
  else if (base && !new RegExp(`^\\s*sitemap\\s*:\\s*${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/sitemap\\.xml\\s*$`, 'im').test(robots)) site.push('robots_no_sitemap');
  if (!base) site.push('sitemap_pending');
  else {
    const want = indexable.map((p) => pageUrl(base, p)).sort();
    const sm = map.get('sitemap.xml');
    if (sm === undefined) site.push('sitemap_missing');
    else if (JSON.stringify(sitemapLocs(sm).sort()) !== JSON.stringify(want)) site.push('sitemap_stale');
  }

  const all = [...site, ...pages.flatMap((p) => p.issues)];
  const out = pages.map(({ path, url, issues, imgs, words }) => ({ path, url, issues, imgs, ...(words === undefined ? {} : { words }) }));
  return { base, site, pages: out, fixable: all.filter((k) => !SEO_WARN_ONLY.includes(k)).length, warnings: all.filter((k) => SEO_WARN_ONLY.includes(k)).length };
}

/** El pedido que manda «Arreglar SEO» empieza con esto (el servidor lo reconoce y agrega las instrucciones exactas). */
export const SEO_FIX_REQUEST = /^(?:Arreglo de SEO:|SEO fix:)/;
/** SEO2: «Revisión a fondo» (solo lee: el servidor la corre en modo Chat). */
export const SEO_REVIEW_REQUEST = /^(?:Revisión de SEO:|SEO review:)/;
