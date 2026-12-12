// siteLook — lo que el correo al cliente toma del propio sitio (diseño C «Editorial», 2026-12-12):
//   · la letra: la que declara su CSS (body y h1, con variables resueltas) y su enlace de Google Fonts;
//   · el logo: su ícono de pestaña convertido a PNG (Gmail y Outlook no muestran .ico, SVG ni WebP). Un .ico se abre aquí
//     (sharp no lo lee): se toma su imagen más grande. Si no se puede leer, el correo va solo con el nombre del negocio.
// Nada se guarda en la base: se lee al mandar (con caché corta), así un cambio de letra o de ícono llega solo al correo.
import sharp from 'sharp';
import crypto from 'crypto';
import { findIcon } from './staticIcon.js';

const isIco = (b) => b.length > 6 && b.readUInt16LE(0) === 0 && b.readUInt16LE(2) === 1 && b.readUInt16LE(4) > 0;

/**
 * La imagen más grande de un .ico, como algo que sharp puede abrir (PNG). Dentro puede venir un PNG tal cual (lo común hoy)
 * o un mapa de bits de Windows (1, 4, 8, 24 o 32 bits, de abajo hacia arriba, con máscara de transparencia). → Buffer | null
 */
export async function icoToPng(buf) {
  const n = buf.readUInt16LE(4);
  let best = null;
  for (let i = 0; i < n && 6 + 16 * (i + 1) <= buf.length; i++) {
    const e = 6 + 16 * i;
    const size = buf.readUInt32LE(e + 8), off = buf.readUInt32LE(e + 12);
    if (off + size > buf.length || size < 8) continue;
    const w = buf[e] || 256, bpp = buf.readUInt16LE(e + 6);
    if (!best || w > best.w || (w === best.w && bpp > best.bpp)) best = { w, bpp, data: buf.subarray(off, off + size) };
  }
  if (!best) return null;
  const d = best.data;
  if (d.readUInt32BE(0) === 0x89504e47) return Buffer.from(d);   // PNG dentro del .ico
  const hdr = d.readUInt32LE(0);
  const w = d.readInt32LE(4), h = Math.abs(d.readInt32LE(8)) / 2, bpp = d.readUInt16LE(14);
  if (hdr < 40 || d.readUInt32LE(16) !== 0 || w <= 0 || w > 512 || !Number.isInteger(h) || h <= 0 || h > 512 || ![1, 4, 8, 24, 32].includes(bpp)) return null;
  const colors = bpp <= 8 ? d.readUInt32LE(32) || 1 << bpp : 0;
  const pix = hdr + colors * 4;
  const stride = Math.ceil((w * bpp) / 32) * 4, maskStride = Math.ceil(w / 32) * 4;
  const mask = pix + stride * h;
  if (mask > d.length) return null;
  const hasMask = mask + maskStride * h <= d.length;
  const out = Buffer.alloc(w * h * 4);
  let anyAlpha = false;
  for (let y = 0; y < h; y++) {
    const row = pix + (h - 1 - y) * stride;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      let b, g, r, a = 255;
      if (bpp >= 24) {
        const p = row + x * (bpp / 8);
        [b, g, r] = [d[p], d[p + 1], d[p + 2]];
        if (bpp === 32) { a = d[p + 3]; if (a) anyAlpha = true; }
      } else {
        const bit = x * bpp, idx = (d[row + (bit >> 3)] >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
        const c = hdr + idx * 4;
        [b, g, r] = [d[c], d[c + 1], d[c + 2]];
      }
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
    }
  }
  // Sin alfa propio (o un 32 bits con alfa todo en 0): la máscara dice qué puntos son transparentes (bit 1).
  if (hasMask && (bpp !== 32 || !anyAlpha)) {
    for (let y = 0; y < h; y++) {
      const row = mask + (h - 1 - y) * maskStride;
      for (let x = 0; x < w; x++) out[(y * w + x) * 4 + 3] = (d[row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
    }
  }
  return sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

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
    } else if (icon?.path) {
      const row = site.find((f) => f.path === icon.path);
      if (row) src = row.stored_in === 'bucket' ? await r.readBinary(projectId, row.path) : Buffer.from((await r.readTexts(projectId, [row.path])).get(row.path) ?? '', 'utf8');
    }
    // shortcut: un ícono en otra dirección (https://…) no se descarga; si algún sitio lo usa, bajarlo con tope de tamaño.
    if (!src?.length || src.length > 2 * 1024 * 1024) return '';
    try {
      if (isIco(src)) src = await icoToPng(src);
      if (!src) return '';
      const png = await sharp(src, { density: 300 }).resize({ height: 96, withoutEnlargement: false }).png().toBuffer();
      const hash = crypto.createHash('sha1').update(png).digest('hex').slice(0, 16);
      return await upload(`${projectId}/email-logo/${hash}.png`, png);
    } catch { return ''; }   // .ico dañado, SVG roto: el correo va con el nombre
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
