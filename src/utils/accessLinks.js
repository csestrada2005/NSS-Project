/**
 * accessLinks — el enlace para entrar al panel (2026-10-20, check de Movimiento Norte: el panel
 * existía y estaba protegido, pero ningún enlace llevaba a él). Sin IA.
 *
 *  - Sólo panel de admin → enlace discreto "Acceso" en el PIE, a /admin.
 *  - Con panel de clientes → enlace visible "Mi cuenta" en el MENÚ, a /cliente.
 *  - Con los dos → los dos, cada uno en su lugar.
 * A /admin y /cliente sin sesión, la guardia muestra el acceso EN SU LUGAR y al entrar se queda
 * en esa dirección. Si el menú o el pie ya enlazan a /login, /admin o /cliente (lo puso la IA),
 * no se agrega nada. Idempotente.
 *
 * Los textos salen del idioma de src/data/site.json (2026-10-21): "Acceso" / "Mi cuenta" en español,
 * "Sign in" / "My account" en inglés; otro idioma: inglés, y se registra. Sin lista de menú ni <nav>, el
 * enlace de cliente entra antes de </header>; si tampoco hay, se avisa (la revisión visual mide que no
 * quede encimado o fuera de lugar).
 */

import { collectLinks } from './linkAudit.js';
import { siteLangOf } from './routeLocale.js';

const HEADER = 'src/components/layout/Header.tsx';
const FOOTER = 'src/components/layout/Footer.tsx';
// El pie "Acceso" es la entrada del dueño: un "Mi cuenta" → /login (lo puso la IA) no lo sustituye (2026-10-23, check de Pilates).
const LOGIN_OR = (role) => new RegExp(role === 'admin' ? '^/admin(/|$)' : `^/(login|${role})(/|$)`);
const TEXT = { es: { access: 'Acceso', account: 'Mi cuenta' }, en: { access: 'Sign in', account: 'My account' } };

const hasLinkTo = (files, role) => [HEADER, FOOTER].some((f) =>
  typeof files.get(f) === 'string' && collectLinks(f, files.get(f)).some((l) => LOGIN_OR(role).test(l.path)));

/** Garantiza `Link` importado de react-router-dom en el archivo. */
function withLinkImport(src) {
  if (/import\s*\{[^}]*\bLink\b[^}]*\}\s*from\s*['"]react-router-dom['"]/.test(src)) return src;
  const named = /import\s*\{([^}]*)\}\s*from\s*(['"])react-router-dom\2/.exec(src);
  if (named) return src.replace(named[0], named[0].replace('{', '{ Link,'));
  return `import { Link } from 'react-router-dom';\n${src}`;
}

const footerBlock = (text) => '      <div className="container mx-auto px-4 pb-6 text-center text-xs opacity-70">\n' +
  `        <Link to="/admin" className="underline underline-offset-2 hover:opacity-100">${text}</Link>\n` +
  '      </div>\n    ';

function addFooterLink(src, text) {
  const at = src.lastIndexOf('</footer>');
  if (at < 0) return null;
  return withLinkImport(src.slice(0, at) + footerBlock(text) + src.slice(at));
}

/** El pie sin el bloque «Acceso» EXACTO que puso Wyrd (un enlace de la IA no se toca); null si no está. */
function dropFooterLink(src) {
  for (const text of Object.values(TEXT).map((t) => t.access)) {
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

function addHeaderLink(src, text) {
  const arr = /(\bconst\s+\w+(?:\s*:\s*[^=]+?)?\s*=\s*\[)([\s\S]*?\b(?:to|href|path|url|link)\s*:[\s\S]*?)(\n?[ \t]*\]\s*(?:as\s+const\s*)?;)/.exec(src);
  if (arr) {
    const k = menuKeys(arr[2]);
    const body = arr[2].replace(/\s*$/, '');
    const next = `${arr[1]}${body}${body.endsWith(',') ? '' : ','}\n  { ${k.label}: '${text}', ${k.link}: '/cliente' },${arr[3]}`;
    return src.replace(arr[0], next);
  }
  // Sin lista de menú: dentro del <nav>; sin <nav>, antes de </header>.
  const link = `<Link to="/cliente" className="text-sm font-medium hover:underline">${text}</Link>`;
  const nav = src.lastIndexOf('</nav>');
  if (nav >= 0) return withLinkImport(src.slice(0, nav) + `        ${link}\n      ` + src.slice(nav));
  const header = src.lastIndexOf('</header>');
  if (header >= 0) return withLinkImport(src.slice(0, header) + `      ${link}\n    ` + src.slice(header));
  return null;
}

/**
 * @param {Map<string,string>} files
 * @param {{ admin: boolean, cliente: boolean, dropAdmin?: boolean }} roles los paneles que tiene el sitio; dropAdmin: se
 *   quitó la última página del panel en este pedido, y sin panel se quita el «Acceso» que puso Wyrd (2026-10-23)
 * @returns {{ files: Map<string,string>, added: string[], missed: string[], langFallback: boolean }} sólo los archivos que cambian
 */
export function ensureAccessLinks(files, { admin, cliente, dropAdmin = false }) {
  const out = new Map();
  const added = [];
  const missed = [];
  const { lang, fallback } = siteLangOf(files);
  const text = TEXT[lang];
  if (!admin && dropAdmin && typeof files.get(FOOTER) === 'string') {
    const next = dropFooterLink(files.get(FOOTER));
    if (next) out.set(FOOTER, next);
  }
  if (admin && !hasLinkTo(files, 'admin') && typeof files.get(FOOTER) === 'string') {
    const next = addFooterLink(files.get(FOOTER), text.access);
    if (next) { out.set(FOOTER, next); added.push(`${text.access} (pie) → /admin`); } else missed.push('pie');
  }
  if (cliente && !hasLinkTo(files, 'cliente') && typeof files.get(HEADER) === 'string') {
    const next = addHeaderLink(files.get(HEADER), text.account);
    if (next) { out.set(HEADER, next); added.push(`${text.account} (menú) → /cliente`); } else missed.push('menú');
  }
  return { files: out, added, missed, langFallback: fallback, dropped: !admin && out.has(FOOTER) };
}
