// Los sitios de Wyrd son de UNA página (BrowserRouter): una dirección como /cliente/mis-reservas la resuelve el navegador, no el hosting.
// Sin esta regla, escribir la dirección o recargar daba 404 del hosting (2026-10-23, check de Pilates).
// Los archivos reales (js, css, imágenes) se sirven antes que cualquier rewrite.

export const SPA_VERCEL_JSON = JSON.stringify({ rewrites: [{ source: '/(.*)', destination: '/index.html' }] }, null, 2) + '\n';

/** Agrega vercel.json con la regla, salvo que el proyecto ya traiga uno propio. @param {Record<string,string>} files */
export function withSpaFallback(files) {
  if (Object.prototype.hasOwnProperty.call(files, 'vercel.json')) return files;
  return { ...files, 'vercel.json': SPA_VERCEL_JSON };
}
