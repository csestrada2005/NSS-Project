// ---------------------------------------------------------------------------
// emailLogo — el logo de los correos de cuenta va en PNG (2026-10-25).
// Wyrd convierte las fotos que se suben a WebP (server/assets.js), y Outlook de escritorio no muestra WebP. Al GUARDAR el diseño
// del correo, si el logo elegido es un WebP del almacén del proyecto, se crea una copia en PNG (alto 96 px = 2x de los 48 del
// correo) en `<proyecto>/email-logo/<huella>.png` y la plantilla usa esa copia. El archivo original no se toca.
// Un logo que ya es PNG/JPG, o que no es del almacén (p. ej. el de Nebu), se deja tal cual.
// ---------------------------------------------------------------------------
import sharp from 'sharp';
import crypto from 'crypto';

const LOGO_HEIGHT = 96;
const MAX_BYTES = 10 * 1024 * 1024;

const isWebp = (url) => /\.webp(\?.*)?$/i.test(url);

/**
 * @param {{ logo: string, projectId: string, publicBase: string, upload: (path: string, png: Buffer) => Promise<string>, fetchImpl?: typeof fetch }} a
 *   publicBase = prefijo público del almacén (…/object/public/project-assets/); upload devuelve la dirección pública del PNG.
 * @returns {Promise<string>} la dirección a poner en el correo; lanza Error con code LOGO_CONVERT si no se pudo convertir.
 */
export async function emailLogoUrl({ logo, projectId, publicBase, upload, fetchImpl = fetch }) {
  if (!logo || !isWebp(logo) || !String(logo).startsWith(publicBase)) return logo ?? '';
  try {
    const r = await fetchImpl(logo);
    if (!r.ok) throw new Error(`descarga ${r.status}`);
    const input = Buffer.from(await r.arrayBuffer());
    if (input.length === 0 || input.length > MAX_BYTES) throw new Error('tamaño');
    const png = await sharp(input).resize({ height: LOGO_HEIGHT, withoutEnlargement: true }).png().toBuffer();
    const hash = crypto.createHash('sha1').update(png).digest('hex').slice(0, 16);
    return await upload(`${projectId}/email-logo/${hash}.png`, png);
  } catch (e) {
    throw Object.assign(new Error(`email logo: ${e?.message ?? e}`), { code: 'LOGO_CONVERT' });
  }
}

