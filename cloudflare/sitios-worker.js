// Servidor de sitios publicados de Wyrd (CF1, 2026-12-05). UN solo Worker para todos los sitios: el dominio pedido dice qué
// proyecto es y su manifiesto dice qué archivo entregar. Lo sube server/sitesCf.js (no se edita en el panel de Cloudflare).
// R2 (binding SITES):
//   hosts/<host>.json        → { "projectId": "…" }  o  { "redirect": "https://dominio" }  (www → raíz)
//   sites/<id>/manifest.json → { "files": { "index.html": { "h": "<sha256>", "t": "text/html" }, … } }
//   sites/<id>/f/<sha256>    → bytes
// El manifiesto se escribe AL FINAL de publicar: cambiarlo es cambiar el sitio entero de golpe.

const CACHE_MS = 10_000;   // shortcut: caché por instancia; tras publicar se tarda ≤10 s en verse, bajarlo si molesta
const cache = new Map();

async function readJson(env, key) {
  const hit = cache.get(key);
  if (hit && hit.at > Date.now() - CACHE_MS) return hit.v;
  const obj = await env.SITES.get(key);
  const v = obj ? await obj.json() : null;
  cache.set(key, { v, at: Date.now() });
  return v;
}

/** `/contacto` → contacto, contacto.html o contacto/index.html (lo primero que exista). */
export function resolvePath(files, pathname) {
  let p;
  try { p = decodeURIComponent(pathname).replace(/^\/+/, ''); } catch { return null; }
  if (p.includes('..')) return null;
  const tries = p === '' || p.endsWith('/') ? [`${p}index.html`] : [p, `${p}.html`, `${p}/index.html`];
  return tries.find((t) => files[t]) ?? null;
}

const text = (status, body) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Método no permitido');
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const entry = await readJson(env, `hosts/${host}.json`);
    if (!entry) return text(404, 'Sitio no encontrado');
    if (entry.redirect) return Response.redirect(`${entry.redirect}${url.pathname}${url.search}`, 308);

    const manifest = await readJson(env, `sites/${entry.projectId}/manifest.json`);
    if (!manifest?.files) return text(404, 'Sitio no publicado');
    const path = resolvePath(manifest.files, url.pathname);
    const status = path ? 200 : 404;
    const file = manifest.files[path ?? '404.html'];
    if (!file) return text(404, 'Página no encontrada');

    // CF3: ETag débil (Cloudflare quita los fuertes al comprimir el HTML) y charset en texto (no depender del <meta> del sitio).
    const etag = `W/"${file.h}"`;
    const type = file.t || 'application/octet-stream';
    const textual = /^text\/|^application\/(javascript|json|manifest\+json|xml)|^image\/svg\+xml/.test(type) && !/charset=/i.test(type);
    const headers = { 'content-type': textual ? `${type}; charset=utf-8` : type, 'cache-control': 'public, max-age=0, must-revalidate', etag };
    const inm = request.headers.get('if-none-match') ?? '';
    if (status === 200 && inm.split(',').map((x) => x.trim().replace(/^W\//, '')).includes(`"${file.h}"`)) return new Response(null, { status: 304, headers });
    const obj = await env.SITES.get(`sites/${entry.projectId}/f/${file.h}`);
    if (!obj) return text(502, 'Falta un archivo del sitio');
    return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers });
  },
};
