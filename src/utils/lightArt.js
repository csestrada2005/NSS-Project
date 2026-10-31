/**
 * lightArt — ilustraciones con fondo blanco que nunca quedan como cuadros (6E · E-B, 2026-10-31). Sin IA.
 *
 * Priority (X8): las ilustraciones del cliente traían fondo blanco y salieron como cuadros blancos sobre el navy. El navegador mide las
 * 4 esquinas al subirlas (imageCorners) y la nota de DESIGN.md lleva la marca [fondo-claro]. Aquí, con esa marca, Wyrd escribe una regla
 * de CSS por imagen (por su nombre de archivo, no por el JSX: la IA la pone con `src={area.image}` y el código no la ve):
 *   - sitio CLARO: se funde con la página (mix-blend-mode: multiply), el blanco desaparece y las líneas quedan.
 *   - sitio OSCURO: va sobre un panel claro, como una hoja de papel (el blanco ya no se ve como error).
 * El bloque se reescribe entero cada vez (idempotente) y se quita si ya no hay imágenes marcadas.
 */
import { parseClientPhotos, LIGHT_BG_MARK } from './clientPhotos.js';
import { isDarkDesign } from './directionTheme.js';

const CSS = 'src/index.css';
const OPEN = '/* wyrd:light-art */';
const CLOSE = '/* /wyrd:light-art */';

/** Nombre del archivo de una URL (sin consulta), en la forma en que aparece en el src. */
export const fileNameOf = (url) => {
  try { return decodeURIComponent(String(url).split('?')[0].split('/').pop() ?? ''); } catch { return String(url).split('?')[0].split('/').pop() ?? ''; }
};

const cssName = (name) => name.replace(/["\\]/g, '');

/** Las imágenes del cliente marcadas con fondo claro en DESIGN.md. */
export const lightBgPhotos = (designMd) => parseClientPhotos(designMd).filter((p) => p.note.includes(LIGHT_BG_MARK));

/** El bloque de CSS ('' si no hay imágenes marcadas). */
export function lightArtCss(designMd) {
  const names = [...new Set(lightBgPhotos(designMd).map((p) => cssName(fileNameOf(p.url))).filter(Boolean))];
  if (names.length === 0) return '';
  const dark = isDarkDesign(designMd);
  const rule = dark
    ? 'background: #fff; padding: 0.75rem; border-radius: 0.5rem;'
    : 'mix-blend-mode: multiply; background: transparent;';
  return [OPEN, ...names.map((n) => `img[src*="${n}"] { ${rule} }`), CLOSE].join('\n');
}

/**
 * @param {Map<string,string>} files
 * @returns {Map<string,string>} sólo el archivo de estilos si cambia (vacío si no hay nada que hacer)
 */
export function applyLightArt(files) {
  const css = files.get(CSS);
  if (typeof css !== 'string') return new Map();
  const block = lightArtCss(files.get('DESIGN.md') ?? '');
  const at = css.indexOf(OPEN);
  const end = at >= 0 ? css.indexOf(CLOSE, at) : -1;
  const without = at >= 0 && end > at ? (css.slice(0, at).trimEnd() + css.slice(end + CLOSE.length)).trimEnd() : css.trimEnd();
  const next = block ? `${without}\n\n${block}\n` : (at >= 0 ? `${without}\n` : css);
  return next === css ? new Map() : new Map([[CSS, next]]);
}
