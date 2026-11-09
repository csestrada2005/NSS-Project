// Aviso de privacidad del sitio (2026-11-09, bloque C). La IA escribe la página del aviso DENTRO del sitio (una sección con id="privacidad"
// y un enlace en el pie); aquí, sin IA, Wyrd la reconoce como el aviso del cliente, saca la dirección de la plataforma que se pegó a mano
// y pone la fecha del día. Los archivos se reciben como pares [ruta, texto] (Map u objeto → Object.entries).

const PUBLIC_UI = /^src\/(App\.tsx|(components|pages)\/.*\.(tsx|jsx))$/;
const OWN_ANCHOR = /\bid=["'](privacidad|privacy|aviso-de-privacidad|aviso-privacidad|privacy-notice)["']/;
const OWN_ROUTE = /\bpath=["']\/(privacidad|privacy|aviso-de-privacidad|aviso-privacidad)["']/;
/** Una dirección de la plataforma (el estudio de Wyrd, privado) NO es el aviso del cliente. */
const PLATFORM_URL = /^https?:\/\/(?:[\w-]+\.)?nebustudio\.(?:app|com)(?:[/?#]|$)/i;

const entriesOf = (files) => (files instanceof Map ? [...files] : Object.entries(files ?? {}));

/** '#privacidad' o '/privacidad' si el sitio trae su propio aviso; si no, null. */
export function ownPrivacyTarget(files) {
  for (const [path, src] of entriesOf(files)) {
    if (typeof src !== 'string' || !PUBLIC_UI.test(path) || /\/(admin|cliente)\b|\.test\./.test(path)) continue;
    const a = OWN_ANCHOR.exec(src);
    if (a) return `#${a[1]}`;
    const r = OWN_ROUTE.exec(src);
    if (r) return `/${r[1]}`;
  }
  return null;
}

/** El aviso que vale: el del dueño (si no es una dirección de la plataforma) o el propio del sitio; si no hay, null. */
export function effectivePrivacyUrl(privacyUrl, files) {
  const own = String(privacyUrl ?? '').trim();
  return own && !PLATFORM_URL.test(own) ? own : ownPrivacyTarget(files);
}

const SITE_TS = 'src/data/site.ts';
const UPDATED = /((?:[ÚU]ltima actualizaci[óo]n|Last updated)\s*:\s*)(\d{4})(?=\s*[.<{\n])/g;

/**
 * Al publicar: (1) siteInfo.privacyUrl lleva el aviso que vale; (2) «Última actualización: 2025» (sólo el año) pasa a la fecha de hoy.
 * shortcut: sólo reescribe el año solo; «Noviembre 2025» o una fecha ya completa se dejan como están, ampliar si aparece.
 */
export function withPrivacyFixes(files, now = new Date()) {
  const out = { ...files };
  const site = out[SITE_TS];
  if (typeof site === 'string') {
    const current = /privacyUrl: (?:"([^"]*)"|null) as string \| null/.exec(site);
    const eff = effectivePrivacyUrl(current?.[1], files);
    if (current && eff && eff !== current[1]) out[SITE_TS] = site.replace(current[0], `privacyUrl: ${JSON.stringify(eff)} as string | null`);
  }
  for (const [path, src] of Object.entries(out)) {
    if (typeof src !== 'string' || !PUBLIC_UI.test(path) || !UPDATED.test(src)) { UPDATED.lastIndex = 0; continue; }
    UPDATED.lastIndex = 0;
    out[path] = src.replace(UPDATED, (_, label) => {
      const en = /^Last/.test(label);
      return label + now.toLocaleDateString(en ? 'en-US' : 'es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
    });
  }
  return out;
}
