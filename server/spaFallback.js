// Los sitios de Wyrd son de UNA página (BrowserRouter): una dirección como /cliente/mis-reservas la resuelve el navegador, no el hosting.
// Sin esto, escribir la dirección o recargar daba 404 del hosting (2026-10-23, check de Pilates y de Galería).
//
// Dos capas (la segunda no depende de que el hosting lea nuestra configuración):
//  1. vercel.json con un rewrite: toda ruta cae en index.html (los archivos reales se sirven antes).
//  2. 404.html que reenvía a "/?__spa=<ruta>", y un script en index.html que restaura la ruta antes de que arranque React.
//     Con (1) funcionando, el 404.html nunca se sirve. Medido el 2026-10-22: con (1) sola, /login seguía en 404 en Vercel.

export const SPA_VERCEL_JSON = JSON.stringify({ rewrites: [{ source: '/(.*)', destination: '/index.html' }] }, null, 2) + '\n';

export const SPA_404_HTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>…</title>
<script>var l=location;l.replace(l.origin+'/?__spa='+encodeURIComponent(l.pathname+l.search+l.hash));</script>
</head><body></body></html>
`;

const RESTORE = "<script>(function(){var m=/[?&]__spa=([^&]*)/.exec(location.search);if(m){history.replaceState(null,'',decodeURIComponent(m[1]));}})();</script>";

/** Agrega vercel.json, 404.html y el script de index.html, sin pisar lo que el proyecto ya traiga. @param {Record<string,string>} files */
export function withSpaFallback(files) {
  const has = (k) => Object.prototype.hasOwnProperty.call(files, k);
  const out = { ...files };
  if (!has('vercel.json')) out['vercel.json'] = SPA_VERCEL_JSON;
  if (!has('public/404.html') && !has('404.html')) out['public/404.html'] = SPA_404_HTML;
  const html = out['index.html'];
  if (typeof html === 'string' && !html.includes('__spa=') && /<\/head>/i.test(html)) {
    out['index.html'] = html.replace(/<\/head>/i, () => `${RESTORE}\n</head>`);
  }
  return out;
}
