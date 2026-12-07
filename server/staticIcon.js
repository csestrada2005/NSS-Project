// ---------------------------------------------------------------------------
// staticIcon — UX2 (2026-12-07, opción A de Samuel): el ícono de la pestaña de un sitio importado es el que trae SU código.
// Ajustes → Publicar lo muestra tal cual y «Cambiar ícono» pone la imagen en el sitio y reescribe las etiquetas de TODAS las
// páginas editables, sin IA (no gasta créditos). Usa el mismo candado que el chat: no se cruza con un retoque.
// ---------------------------------------------------------------------------
import { randomBytes } from 'node:crypto';
import { isSafeSvg } from './assets.js';

export const ICON_MAX_BYTES = 1024 * 1024;
const ICON_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };
const MIME_OF = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', gif: 'image/gif' };
const isHtml = (p) => /\.html?$/i.test(p);
// <link> cuyo rel es «icon» o «shortcut icon» (no apple-touch-icon ni mask-icon: esos son otros usos).
const ICON_LINK = /<link\b(?=[^>]*\brel\s*=\s*["']?\s*(?:shortcut\s+)?icon\s*["']?[\s/>])[^>]*>/gi;

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
function resolve(dir, href) {
  const stack = [];
  for (const s of (href.startsWith('/') ? href.slice(1) : dir + href).split('/')) {
    if (s === '..') stack.pop(); else if (s && s !== '.') stack.push(s);
  }
  return stack.join('/') || null;
}
/** Ruta del sitio `target` escrita desde la página `page` (para que una página en una carpeta apunte bien). */
export function relFrom(page, target) {
  const up = dirOf(page).split('/').filter(Boolean).length;
  return '../'.repeat(up) + target;
}

/**
 * El ícono que usa una página. → { path } (archivo del sitio) | { url } (dirección de afuera) | { data } (escrito dentro de la página) | null.
 * Sin etiqueta, el navegador pide /favicon.ico: si el sitio lo trae, ese es.
 */
export function findIcon(html, page, sitePaths) {
  for (const tag of html.match(ICON_LINK) ?? []) {
    // Hasta la MISMA comilla con que abre: un SVG escrito dentro trae comillas simples dentro de dobles (Juul).
    const href = /\bhref\s*=\s*(["'])(.*?)\1|\bhref\s*=\s*([^\s>"']+)/i.exec(tag);
    const h = (href?.[2] ?? href?.[3] ?? '').trim();
    if (!h) continue;
    if (/^data:image\//i.test(h)) return { data: h };   // UX2a-fix: Juul lo trae así (check 2026-12-07)
    if (/^data:/i.test(h)) continue;
    if (/^(https?:)?\/\//i.test(h)) return { url: h };
    const path = resolve(dirOf(page), h.split(/[?#]/)[0]);
    if (path) return { path };
  }
  return sitePaths.includes('favicon.ico') ? { path: 'favicon.ico' } : null;
}

/** Quita las etiquetas de ícono de la página y pone una sola, apuntando a `target`. → html (igual si no hay <head>). */
export function setIconTag(html, page, target) {
  const tag = `<link rel="icon" href="${relFrom(page, target)}">`;
  const clean = html.replace(ICON_LINK, '');
  if (/<head\b[^>]*>/i.test(clean)) return clean.replace(/<head\b[^>]*>/i, (h) => `${h}\n  ${tag}`);
  return clean;
}

const fail = (res, status, code, message) => res.status(status).json({ error: message, code });

export function registerStaticIcon(app, { repo, requireOwner, busy = new Set() }) {
  async function ownedStatic(req, res, projectId) {
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const project = await r.getProject(projectId);
    if (!project) { fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.'); return null; }
    if (project.kind !== 'static') { fail(res, 409, 'NOT_STATIC', 'Este proyecto no es un sitio importado.'); return null; }
    return r;
  }
  async function current(r, projectId) {
    const site = await r.listSiteFiles(projectId);
    const paths = site.map((f) => f.path);
    const home = paths.includes('index.html') ? 'index.html' : paths.find(isHtml);
    if (!home) return { site, icon: null };
    const html = (await r.readTexts(projectId, [home])).get(home) ?? '';
    const icon = findIcon(html, home, paths);
    return { site, icon: icon?.path && !paths.includes(icon.path) ? { ...icon, missing: true } : icon };
  }

  /** { icon: { path, missing? } | { url } | null } */
  app.get('/api/projects/:projectId/site-icon', async (req, res) => {
    try {
      const r = await ownedStatic(req, res, req.params.projectId);
      if (!r) return;
      res.json({ icon: (await current(r, req.params.projectId)).icon });
    } catch (e) { fail(res, 500, 'ICON_FAILED', e.message); }
  });

  /** Los bytes del ícono actual (para la miniatura de Ajustes). */
  app.get('/api/projects/:projectId/site-icon/file', async (req, res) => {
    try {
      const { projectId } = req.params;
      const r = await ownedStatic(req, res, projectId);
      if (!r) return;
      const { site, icon } = await current(r, projectId);
      const row = icon?.path && site.find((f) => f.path === icon.path);
      if (!row) return fail(res, 404, 'NO_ICON', 'Este sitio no tiene ícono.');
      const buf = row.stored_in === 'bucket' ? await r.readBinary(projectId, row.path) : Buffer.from((await r.readTexts(projectId, [row.path])).get(row.path) ?? '', 'utf8');
      if (!buf) return fail(res, 404, 'NO_ICON', 'Este sitio no tiene ícono.');
      const ext = row.path.split('.').pop().toLowerCase();
      res.set('Content-Type', MIME_OF[ext] ?? 'application/octet-stream').set('Cache-Control', 'no-store').send(buf);
    } catch (e) { fail(res, 500, 'ICON_FAILED', e.message); }
  });

  /** body { type, data (base64) } → la imagen va al sitio y todas las páginas editables apuntan a ella. */
  app.put('/api/projects/:projectId/site-icon', async (req, res) => {
    const { projectId } = req.params;
    if (busy.has(projectId)) return fail(res, 409, 'BUSY', 'Hay un cambio en curso; intenta en un momento.');
    busy.add(projectId);
    try {
      const r = await ownedStatic(req, res, projectId);
      if (!r) return;
      const ext = ICON_TYPES[req.body?.type];
      if (!ext) return fail(res, 400, 'BAD_TYPE', 'Usa PNG, JPG, WebP, SVG o ICO.');
      const buf = Buffer.from(String(req.body?.data ?? ''), 'base64');
      if (buf.length === 0) return fail(res, 400, 'EMPTY', 'El archivo está vacío.');
      if (buf.length > ICON_MAX_BYTES) return fail(res, 413, 'TOO_LARGE', 'El ícono pesa más de 1 MB.');
      if (ext === 'svg' && !isSafeSvg(buf.toString('utf8'))) return fail(res, 400, 'UNSAFE_SVG', 'SVG con scripts no permitido.');
      const site = await r.listSiteFiles(projectId);
      const editable = site.filter((f) => isHtml(f.path) && f.stored_in === 'files').map((f) => f.path);
      if (editable.length === 0) return fail(res, 409, 'NO_PAGES', 'El sitio no tiene páginas que se puedan cambiar.');
      // shortcut: nombre nuevo cada vez (el almacén no sobrescribe); el ícono anterior se queda en el sitio sin usarse.
      const path = `assets/favicon-${randomBytes(3).toString('hex')}.${ext}`;
      await r.putBinary(projectId, path, buf, MIME_OF[ext]);
      try {
        await r.addSiteFile({ project_id: projectId, path, size_bytes: buf.length, content_type: MIME_OF[ext], stored_in: 'bucket' });
      } catch (err) { await r.removeBinary(projectId, [path]).catch(() => {}); throw err; }
      const texts = await r.readTexts(projectId, editable);
      const changed = new Map();
      for (const p of editable) {
        const before = texts.get(p) ?? '';
        const after = setIconTag(before, p, path);
        if (after !== before) changed.set(p, after);
      }
      await r.writeTexts(projectId, changed);
      await r.setSizes(projectId, [...changed].map(([p, h]) => ({ path: p, size: Buffer.byteLength(h, 'utf8') })));
      res.json({ icon: { path }, pages: changed.size, paths: [...changed.keys()] });
    } catch (e) { fail(res, 500, 'ICON_FAILED', e.message); } finally { busy.delete(projectId); }
  });
}
