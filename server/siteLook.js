// siteLook — lo que el correo al cliente toma del propio sitio (diseño C «Editorial», 2026-12-12):
//   · la letra: la que declara su CSS (body y h1, con variables resueltas) y su enlace de Google Fonts;
//   · el logo: su ícono de pestaña convertido a PNG (Gmail y Outlook no muestran .ico, SVG ni WebP). Un .ico no se puede
//     convertir: entonces el correo va solo con el nombre del negocio.
// Nada se guarda en la base: se lee al mandar (con caché corta), así un cambio de letra o de ícono llega solo al correo.
import sharp from 'sharp';
import crypto from 'crypto';
import { findIcon } from './staticIcon.js';

const FONT_LINK = /https:\/\/fonts\.googleapis\.com\/css2?\?[^"'()\s<>]+/gi;
const GENERIC = /\b(serif|sans-serif|monospace|cursive|system-ui)\b/i;

const cssOf = (path, text) => (/\.css$/i.test(path) ? text : [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n'));

/** Una pila de letras apta para un atributo style: sin comillas dobles ni nada raro, con una genérica al final. */
function cleanStack(raw, generic) {
  const s = String(raw ?? '').replace(/!important/gi, '').replace(/"/g, "'").replace(/[^\w\s',-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!s || /^(inherit|initial|unset|var)\b/i.test(s)) return null;
  return GENERIC.test(s) ? s : `${s}, ${generic}`;
}

/**
 * @param {{ path: string, text: string }[]} files  la página de inicio y las hojas de estilo del sitio
 * @returns {{ heading: string, body: string, href: string | null }}  pilas listas para style="font-family:…" y la hoja de Google Fonts
 */
export function siteFonts(files) {
  const css = files.map((f) => cssOf(f.path, String(f.text ?? ''))).join('\n');
  const vars = {};
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)) vars[m[1]] ??= m[2].trim();
  const resolve = (v) => {
    let out = v;
    for (let i = 0; i < 4 && /var\(/.test(out); i++) out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g, (_, n, fb) => vars[n] ?? fb ?? '');
    return out;
  };
  const ruleFont = (want) => {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!m[1].split(',').some((sel) => want.test(sel.trim()))) continue;
      const f = /(?:^|[;\s])font-family\s*:\s*([^;}]+)/i.exec(m[2]);
      if (f) return resolve(f[1]);
    }
    return null;
  };
  const all = files.map((f) => String(f.text ?? '')).join('\n');
  const href = (all.match(FONT_LINK) ?? [])[0]?.replace(/&amp;/g, '&') ?? null;
  const families = href ? [...href.matchAll(/family=([^:&]+)/g)].map((m) => `'${decodeURIComponent(m[1].replace(/\+/g, ' '))}'`) : [];
  const body = cleanStack(ruleFont(/^(body|html|:root)$/i), 'Arial, sans-serif') ?? cleanStack(families[1] ?? families[0], 'Arial, sans-serif') ?? 'Arial, Helvetica, sans-serif';
  const heading = cleanStack(ruleFont(/^h1\b/i) ?? ruleFont(/^(h1|h2)\b/i), 'Georgia, serif') ?? cleanStack(families[0], 'Georgia, serif') ?? body;
  return { heading, body, href };
}

/**
 * `repo` = el de los sitios importados (listSiteFiles, readTexts, readBinary). `upload(path, png)` → dirección pública del PNG.
 * → (projectId) => Promise<{ logo: string, fonts: { heading, body, href } }>
 */
export function createSiteLook({ repo, upload, ttlMs = 10 * 60_000, now = Date.now }) {
  const cache = new Map();
  async function logoOf(r, projectId, site, paths, home, homeHtml) {
    const icon = findIcon(homeHtml, home, paths);
    let src = null;
    if (icon?.data) {
      const m = /^data:image\/[\w.+-]+(;base64)?,(.*)$/is.exec(icon.data);
      if (m) src = m[1] ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]), 'utf8');
    } else if (icon?.path && !/\.ico$/i.test(icon.path)) {
      const row = site.find((f) => f.path === icon.path);
      if (row) src = row.stored_in === 'bucket' ? await r.readBinary(projectId, row.path) : Buffer.from((await r.readTexts(projectId, [row.path])).get(row.path) ?? '', 'utf8');
    }
    // shortcut: un ícono en otra dirección (https://…) no se descarga; si algún sitio lo usa, bajarlo con tope de tamaño.
    if (!src?.length || src.length > 2 * 1024 * 1024) return '';
    try {
      const png = await sharp(src, { density: 300 }).resize({ height: 96, withoutEnlargement: false }).png().toBuffer();
      const hash = crypto.createHash('sha1').update(png).digest('hex').slice(0, 16);
      return await upload(`${projectId}/email-logo/${hash}.png`, png);
    } catch { return ''; }   // .ico raro, SVG roto: el correo va con el nombre
  }
  return async function look(projectId) {
    const hit = cache.get(projectId);
    if (hit && now() - hit.at < ttlMs) return hit.value;
    const r = repo();
    const site = await r.listSiteFiles(projectId);
    const paths = site.map((f) => f.path);
    const home = paths.includes('index.html') ? 'index.html' : paths.find((p) => /\.html?$/i.test(p));
    const css = site.filter((f) => f.stored_in === 'files' && /\.css$/i.test(f.path) && !/^(vendor|wyrd)\//.test(f.path)).slice(0, 10).map((f) => f.path);
    const texts = await r.readTexts(projectId, [home, ...css].filter(Boolean));
    const homeHtml = home ? texts.get(home) ?? '' : '';
    const value = {
      fonts: siteFonts([...texts].map(([path, text]) => ({ path, text }))),
      logo: home ? await logoOf(r, projectId, site, paths, home, homeHtml).catch(() => '') : '',
    };
    cache.set(projectId, { at: now(), value });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return value;
  };
}
