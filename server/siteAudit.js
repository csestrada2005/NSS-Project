// W3 «Revisión antes de publicar» (2026-11-29): lo que un cliente no debería ver en vivo. Solo avisa; los secretos siguen bloqueando aparte
// (server/staticPublish.js). Título, descripción, repetidos, noindex, alt y favicon salen de la misma revisión de SEO de Analíticas (B9a).
// shortcut: lee las páginas con expresiones regulares y solo sigue enlaces de .html (no url() de CSS ni rutas armadas en JS); si da falsos rotos, pasar a un parser.
import { auditSeo, seoPages } from '../src/utils/seoAudit.js';

export const MAX_IMAGE_BYTES = 500 * 1024;
export const MAX_IMAGE_WIDTH = 2500;
const SKIP = /(^|\/)(vendor|lib|node_modules|wyrd)\//i;   // librerías y archivos propios de Wyrd

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined) ?? null;
const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
const IMG_TAGS = new Set(['img', 'source', 'video', 'audio']);

/** Referencias internas de una página: [{ tag, url }] sin comentarios ni el cuerpo de los <script>. */
function refsOf(html) {
  const clean = html.replace(/<!--[\s\S]*?-->/g, '').replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, '$1');
  const out = [];
  for (const m of clean.matchAll(/<(a|link|img|script|source|iframe|video|audio)\b[^>]*>/gi)) {
    const tag = m[1].toLowerCase();
    const t = m[0];
    if (tag === 'a' || tag === 'link') { const h = attr(t, 'href'); if (h) out.push({ tag, url: h }); continue; }
    const s = attr(t, 'src'); if (s) out.push({ tag, url: s });
    const set = attr(t, 'srcset'); if (set) for (const part of set.split(',')) { const u = part.trim().split(/\s+/)[0]; if (u) out.push({ tag, url: u }); }
    const poster = attr(t, 'poster'); if (poster) out.push({ tag, url: poster });
  }
  return out;
}

/** Ruta del archivo al que apunta `url` desde `page`, o null si es externa / no es un archivo (#, mailto:, plantillas). */
function resolve(page, url) {
  const u = url.trim();
  if (!u || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u) || /\$\{|\{\{|<%/.test(u)) return null;
  let p = u.split(/[?#]/)[0];
  if (!p) return null;
  try { p = decodeURIComponent(p); } catch { /* se deja tal cual */ }
  const parts = (p.startsWith('/') ? [] : page.split('/').slice(0, -1));
  for (const seg of p.replace(/^\/+/, '').split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');   // termina en '' si la dirección terminaba en '/'
}

/** ¿Existe? Sin cleanUrls de Vercel, pero se acepta /x por x.html o x/index.html para no dar falsos rotos. */
function exists(paths, p) {
  if (p === '' || p.endsWith('/')) return paths.has(`${p}index.html`);
  return paths.has(p) || paths.has(`${p}.html`) || paths.has(`${p}/index.html`);
}

/**
 * @param {{ path: string, size: number, text?: string|null, width?: number|null }[]} files  text = archivos de texto; width = fotos (px)
 * @returns {{ findings: { tipo: string, gravedad: 'antes'|'espera', donde: string, detalle: string }[], peso: { total: number, inicio: number } }}
 */
export function auditSite(files) {
  const findings = [];
  const add = (tipo, gravedad, donde, detalle = '') => findings.push({ tipo, gravedad, donde, detalle });
  const byPath = new Map(files.map((f) => [f.path, f]));
  const paths = new Set(byPath.keys());
  const texts = files.filter((f) => typeof f.text === 'string');

  // Textos de relleno y marcas sin conectar (en .html, .js y .json del sitio, no de librerías).
  for (const f of texts) {
    if (!/\.(html?|m?js|json)$/i.test(f.path) || SKIP.test(f.path)) continue;
    const pend = new Set([...f.text.matchAll(/\[PENDIENTE:[^\]\n]{0,80}\]?/g)].map((m) => m[0]));
    for (const s of [...pend].slice(0, 5)) add('pendiente', 'antes', f.path, s);
    const marks = new Set([...f.text.matchAll(/\/\/\s*WYRD:\s*conectar[^\n]{0,60}/gi)].map((m) => m[0].trim()));
    for (const s of [...marks].slice(0, 5)) add('wyrd_conectar', 'antes', f.path, s);
  }

  // Lo de SEO, con la misma revisión que Analíticas.
  const seo = auditSeo(texts.map((f) => [f.path, f.text]), null);
  const SEO = { noindex_home: ['noindex_inicio', 'antes'], title_missing: ['sin_titulo', 'antes'], noindex_page: ['noindex', 'espera'], desc_missing: ['sin_descripcion', 'espera'], title_duplicate: ['titulo_repetido', 'espera'], img_alt: ['sin_alt', 'espera'] };
  for (const p of seo.pages) for (const k of p.issues) if (SEO[k]) add(SEO[k][0], SEO[k][1], p.path, k === 'img_alt' ? String(p.imgs) : '');
  const home = byPath.get('index.html')?.text ?? '';
  if (seo.pages[0]?.issues.includes('favicon_missing') && !paths.has('favicon.ico')) add('sin_favicon', 'espera', 'index.html');
  if (home && !/<meta\b[^>]*\bproperty\s*=\s*["']?og:image["'\s>]/i.test(home)) add('sin_imagen_compartir', 'espera', 'index.html');

  // Enlaces e imágenes que apuntan a archivos que no existen; de paso, lo que carga la página de inicio.
  const homeFiles = new Set(['index.html']);
  for (const page of seoPages([...paths])) {
    const seen = new Set();
    for (const r of refsOf(byPath.get(page)?.text ?? '')) {
      const p = resolve(page, r.url);
      if (p === null) continue;
      if (exists(paths, p)) {
        if (page === 'index.html' && r.tag !== 'a' && paths.has(p)) homeFiles.add(p);
        continue;
      }
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      add(IMG_TAGS.has(r.tag) ? 'imagen_rota' : 'enlace_roto', 'antes', page, r.url);
    }
  }

  // Fotos pesadas o muy anchas (el SVG no cuenta: es dibujo, no foto).
  for (const f of files) {
    const heavy = f.size > MAX_IMAGE_BYTES;
    const wide = (f.width ?? 0) > MAX_IMAGE_WIDTH;
    if (!/\.(jpe?g|png|webp|gif|avif)$/i.test(f.path) || (!heavy && !wide)) continue;
    add('imagen_grande', 'espera', f.path, [fmtBytes(f.size), f.width ? `${f.width} px` : null].filter(Boolean).join(' · '));
  }

  const sum = (list) => list.reduce((n, f) => n + (f?.size ?? 0), 0);
  return { findings, peso: { total: sum(files), inicio: sum([...homeFiles].map((p) => byPath.get(p))) } };
}
