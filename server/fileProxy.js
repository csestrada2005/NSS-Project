// ---------------------------------------------------------------------------
// fileProxy — los archivos del CRM (comprobantes, archivos del cliente, transcripts, imágenes de contenido) se abren desde
// nuestro dominio y no desde supabase.co (2026-11-05, pedido de Samuel: «no quiero que se vea dominio de supabase»).
//
// No hay permisos nuevos aquí: el navegador sigue pidiéndole a Supabase la URL firmada (con la sesión de la persona, o sea con las
// reglas de la base) y sólo cambia el enlace: /api/file/<bucket>/<ruta>?token=<firma de Supabase>. El token YA autoriza la descarga
// por unos minutos; este servidor sólo la trae. Por eso: bucket en lista cerrada, ruta sin «..», y nunca se ejecuta lo que se sirve
// (el archivo lo subió un usuario y ahora viene de NUESTRO origen: sólo imágenes/PDF/texto van «en línea», lo demás se descarga).
// ---------------------------------------------------------------------------

import { FILE_BUCKETS } from '../src/utils/fileUrl.js';

const INLINE = /^(image\/(png|jpe?g|webp|gif)|application\/pdf|text\/plain)(;|$)/i;
const TOKEN = /^[\w.-]{20,3000}$/;

export function fileProxy({ supabaseUrl, fetchImpl = fetch }) {
  return async (req, res) => {
    const bucket = String(req.params.bucket ?? '');
    const rest = String(req.params[0] ?? '');
    const token = String(req.query.token ?? '');
    const bad = !supabaseUrl || !FILE_BUCKETS.has(bucket) || !rest || rest.length > 400 || /(^|[\\/])\.\.?([\\/]|$)/.test(rest) || rest.includes('\\') || !TOKEN.test(token);
    if (bad) return res.status(400).send('Enlace no válido.');
    const target = `${supabaseUrl}/storage/v1/object/sign/${bucket}/${rest.split('/').map(encodeURIComponent).join('/')}?token=${token}`;
    let upstream;
    try { upstream = await fetchImpl(target); } catch { return res.status(502).send('No se pudo abrir el archivo.'); }
    if (!upstream.ok) return res.status(404).send('El enlace venció o el archivo no existe.');
    const type = upstream.headers.get('content-type') || 'application/octet-stream';
    const name = rest.split('/').pop().replace(/[^\w.\- ]+/g, '_');
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', `${INLINE.test(type) ? 'inline' : 'attachment'}; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(Buffer.from(await upstream.arrayBuffer()));
  };
}
