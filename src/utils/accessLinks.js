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
 * shortcut: los textos van en español (como los del módulo de cuentas); cuando haya idioma por
 * proyecto, tomar el texto de ahí.
 */

import { collectLinks } from './linkAudit.js';

const HEADER = 'src/components/layout/Header.tsx';
const FOOTER = 'src/components/layout/Footer.tsx';
const LOGIN_OR = (role) => new RegExp(`^/(login|${role})(/|$)`);

const hasLinkTo = (files, role) => [HEADER, FOOTER].some((f) =>
  typeof files.get(f) === 'string' && collectLinks(f, files.get(f)).some((l) => LOGIN_OR(role).test(l.path)));

/** Garantiza `Link` importado de react-router-dom en el archivo. */
function withLinkImport(src) {
  if (/import\s*\{[^}]*\bLink\b[^}]*\}\s*from\s*['"]react-router-dom['"]/.test(src)) return src;
  const named = /import\s*\{([^}]*)\}\s*from\s*(['"])react-router-dom\2/.exec(src);
  if (named) return src.replace(named[0], named[0].replace('{', '{ Link,'));
  return `import { Link } from 'react-router-dom';\n${src}`;
}

function addFooterLink(src) {
  const at = src.lastIndexOf('</footer>');
  if (at < 0) return null;
  const block = '      <div className="container mx-auto px-4 pb-6 text-center text-xs opacity-70">\n' +
    '        <Link to="/admin" className="underline underline-offset-2 hover:opacity-100">Acceso</Link>\n' +
    '      </div>\n    ';
  return withLinkImport(src.slice(0, at) + block + src.slice(at));
}

/** Claves de los objetos del menú ({ label, to } u otras): la del texto y la del destino. */
function menuKeys(arrayBody) {
  const obj = /\{([^{}]*)\}/.exec(arrayBody)?.[1] ?? '';
  const pairs = [...obj.matchAll(/(\w+)\s*:\s*(["'])(.*?)\2/g)].map((m) => ({ key: m[1], value: m[3] }));
  const link = pairs.find((p) => /^[/#]/.test(p.value));
  const label = pairs.find((p) => p !== link);
  return { label: label?.key ?? 'label', link: link?.key ?? 'to' };
}

function addHeaderLink(src) {
  const arr = /(\bconst\s+\w+(?:\s*:\s*[^=]+?)?\s*=\s*\[)([\s\S]*?\b(?:to|href|path|url|link)\s*:[\s\S]*?)(\n?[ \t]*\]\s*(?:as\s+const\s*)?;)/.exec(src);
  if (arr) {
    const k = menuKeys(arr[2]);
    const body = arr[2].replace(/\s*$/, '');
    const next = `${arr[1]}${body}${body.endsWith(',') ? '' : ','}\n  { ${k.label}: 'Mi cuenta', ${k.link}: '/cliente' },${arr[3]}`;
    return src.replace(arr[0], next);
  }
  const at = src.lastIndexOf('</nav>');
  if (at < 0) return null;
  const link = '        <Link to="/cliente" className="text-sm font-medium hover:underline">Mi cuenta</Link>\n      ';
  return withLinkImport(src.slice(0, at) + link + src.slice(at));
}

/**
 * @param {Map<string,string>} files
 * @param {{ admin: boolean, cliente: boolean }} roles los paneles que tiene el sitio
 * @returns {{ files: Map<string,string>, added: string[], missed: string[] }} sólo los archivos que cambian
 */
export function ensureAccessLinks(files, { admin, cliente }) {
  const out = new Map();
  const added = [];
  const missed = [];
  if (admin && !hasLinkTo(files, 'admin') && typeof files.get(FOOTER) === 'string') {
    const next = addFooterLink(files.get(FOOTER));
    if (next) { out.set(FOOTER, next); added.push('Acceso (pie) → /admin'); } else missed.push('pie');
  }
  if (cliente && !hasLinkTo(files, 'cliente') && typeof files.get(HEADER) === 'string') {
    const next = addHeaderLink(files.get(HEADER));
    if (next) { out.set(HEADER, next); added.push('Mi cuenta (menú) → /cliente'); } else missed.push('menú');
  }
  return { files: out, added, missed };
}
