/**
 * accessLinks — el enlace para entrar al sitio (2026-10-20, check de Movimiento Norte: el panel existía y estaba protegido,
 * pero ningún enlace llevaba a él). Sin IA.
 *
 * 2026-10-27 (Samuel): UN solo acceso, `/login`. Antes había «Acceso» → /admin en el pie y «Mi cuenta» → /cliente en el menú; ya
 * no se crean. Si el sitio tiene algún panel (admin, clientes o la zona de un rol creado por el dueño), el menú recibe UN enlace
 * a /login («Acceso» / «Sign in»); /login lleva a cada persona a su zona según su rol. Un sitio que ya enlaza a /login, /admin
 * o /cliente (lo puso la IA, o los puso Wyrd antes de este cambio) no se toca: los sitios viejos se dejan como están.
 *
 * Z9 (2026-10-31, AC-A, Samuel): si el único panel es el de admin NO hay enlace público (el dueño entra por /login y el mensaje final se
 * lo dice). Con panel de clientes o de otro rol el enlace va en el menú o DENTRO del contenedor del header; nunca suelto antes de </header>.
 *
 * Los textos salen del idioma de src/data/site.json: "Acceso" en español, "Sign in" en inglés; otro idioma: inglés, y se
 * registra. Sin lista de menú ni <nav>, el enlace entra en el último contenedor (<div>) del header; si tampoco hay, se avisa. Idempotente.
 */

import { collectLinks } from './linkAudit.js';
import { siteLangOf } from './routeLocale.js';

const HEADER = 'src/components/layout/Header.tsx';
const FOOTER = 'src/components/layout/Footer.tsx';
// Cualquier entrada que el sitio ya tenga: el login único, o los accesos de antes (/admin, /cliente).
const ENTRY = /^\/(login|admin|cliente)(\/|$)/;
const TEXT = { es: { access: 'Acceso' }, en: { access: 'Sign in' } };

const hasEntryLink = (files) => [HEADER, FOOTER].some((f) =>
  typeof files.get(f) === 'string' && collectLinks(f, files.get(f)).some((l) => ENTRY.test(l.path)));

/** Garantiza `Link` importado de react-router-dom en el archivo. */
export function withLinkImport(src) {
  if (/import\s*\{[^}]*\bLink\b[^}]*\}\s*from\s*['"]react-router-dom['"]/.test(src)) return src;
  const named = /import\s*\{([^}]*)\}\s*from\s*(['"])react-router-dom\2/.exec(src);
  if (named) return src.replace(named[0], named[0].replace('{', '{ Link,'));
  return `import { Link } from 'react-router-dom';\n${src}`;
}

// Sólo para QUITAR el «Acceso» del pie que Wyrd puso en sitios de antes de 2026-10-27 (ya no se agrega uno nuevo).
const footerBlock = (text) => '      <div className="container mx-auto px-4 pb-6 text-center text-xs opacity-70">\n' +
  `        <Link to="/admin" className="underline underline-offset-2 hover:opacity-100">${text}</Link>\n` +
  '      </div>\n    ';

/** El pie sin el bloque «Acceso» EXACTO que puso Wyrd (un enlace de la IA no se toca); null si no está. */
function dropFooterLink(src) {
  for (const text of ['Acceso', 'Sign in']) {
    const at = src.indexOf(footerBlock(text));
    if (at >= 0) return src.slice(0, at) + src.slice(at + footerBlock(text).length);
  }
  return null;
}

/** Claves de los objetos del menú ({ label, to } u otras): la del texto y la del destino. */
function menuKeys(arrayBody) {
  const obj = /\{([^{}]*)\}/.exec(arrayBody)?.[1] ?? '';
  const pairs = [...obj.matchAll(/(\w+)\s*:\s*(["'])(.*?)\2/g)].map((m) => ({ key: m[1], value: m[3] }));
  const link = pairs.find((p) => /^[/#]/.test(p.value));
  const label = pairs.find((p) => p !== link);
  return { label: label?.key ?? 'label', link: link?.key ?? 'to' };
}

/**
 * Un enlace más en el menú del archivo: al arreglo del menú; sin arreglo, dentro del <nav>; sin <nav>, dentro del último <div> del header.
 * null si no hay dónde ponerlo (no se inventa).
 */
export function addMenuLink(src, text, to) {
  const arr = /(\bconst\s+\w+(?:\s*:\s*[^=]+?)?\s*=\s*\[)([\s\S]*?\b(?:to|href|path|url|link)\s*:[\s\S]*?)(\n?[ \t]*\]\s*(?:as\s+const\s*)?;)/.exec(src);
  if (arr) {
    const k = menuKeys(arr[2]);
    const body = arr[2].replace(/\s*$/, '');
    const next = `${arr[1]}${body}${body.endsWith(',') ? '' : ','}\n  { ${k.label}: '${text}', ${k.link}: '${to}' },${arr[3]}`;
    return src.replace(arr[0], next);
  }
  const link = `<Link to="${to}" className="text-sm font-medium hover:underline">${text}</Link>`;
  const nav = src.lastIndexOf('</nav>');
  if (nav >= 0) return withLinkImport(src.slice(0, nav) + `        ${link}\n      ` + src.slice(nav));
  // Nunca suelto entre el contenido y </header>: sin un contenedor donde meterlo, no se pone (y se avisa).
  const header = src.lastIndexOf('</header>');
  const box = header >= 0 ? src.lastIndexOf('</div>', header) : -1;
  if (box > src.indexOf('<header')) return withLinkImport(src.slice(0, box) + `  ${link}\n      ` + src.slice(box));
  return null;
}

/**
 * @param {Map<string,string>} files
 * @param {{ admin: boolean, cliente: boolean, roles?: boolean, dropAdmin?: boolean }} panels los paneles que tiene el sitio
 *   (`roles`: la zona de un rol creado por el dueño); dropAdmin: se quitó la última página del panel en este pedido, y sin
 *   panel se quita el «Acceso» del pie que puso Wyrd en los sitios de antes (2026-10-23)
 * @returns {{ files: Map<string,string>, added: string[], missed: string[], langFallback: boolean, dropped: boolean, adminOnly: boolean }} sólo los archivos que cambian
 *   (`adminOnly`: el único panel es el de admin, así que no hay enlace público)
 */
export function ensureAccessLinks(files, { admin, cliente, roles = false, dropAdmin = false }) {
  const out = new Map();
  const added = [];
  const missed = [];
  const { lang, fallback } = siteLangOf(files);
  const text = TEXT[lang];
  if (!admin && dropAdmin && typeof files.get(FOOTER) === 'string') {
    const next = dropFooterLink(files.get(FOOTER));
    if (next) out.set(FOOTER, next);
  }
  if ((cliente || roles) && !hasEntryLink(files) && typeof files.get(HEADER) === 'string') {
    const next = addMenuLink(files.get(HEADER), text.access, '/login');
    if (next) { out.set(HEADER, next); added.push(`${text.access} (menú) → /login`); } else missed.push('menú');
  }
  return { files: out, added, missed, langFallback: fallback, dropped: !admin && out.has(FOOTER), adminOnly: admin && !cliente && !roles };
}
