/**
 * svgSignature — el SVG de la firma del cliente, inline (6E · E-D, pendiente cerrado 2026-10-31). Sin IA.
 *
 * firma/StrokeDraw dibuja los trazos de un <svg> que está dentro de la página; un archivo subido solo tiene una dirección (<img> no se puede animar,
 * y el kit no puede hacer fetch). El navegador lee el texto del SVG al subirlo (paso 2) y aquí se convierte, SIN IA, en un componente
 * `src/components/SignatureArt.tsx`. Solo se aceptan formas simples con trazos: cualquier cosa que pueda ejecutar o cargar algo
 * (script, style, image, foreignObject, use, text, on*=, href, url() externo) devuelve null y la firma queda estática.
 */

export const SVG_MAX_BYTES = 40_000;
export const SIGNATURE_ART_PATH = 'src/components/SignatureArt.tsx';

const ALLOWED = new Set(['svg', 'g', 'path', 'line', 'polyline', 'polygon', 'circle', 'ellipse', 'rect', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath']);
const SKIP_ATTR = /^(xmlns|xml:|xlink:|version$|enable-background|data-|aria-|role$|focusable$|tabindex$)/i;
// En la raíz el tamaño lo da la página (la caja), no el archivo.
const SKIP_ROOT_ATTR = /^(width|height|x|y)$/i;
const ATTR_NAME = /^[a-zA-Z][\w:-]*$/;
const camel = (n) => n.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const ATTR_RENAME = { class: 'className', for: 'htmlFor' };

/** ¿Algún trazo real? (stroke con un color, no «none»), en atributo o en style. */
export function hasStrokes(svg) {
  return /\bstroke\s*=\s*["'](?!none["'])[^"']+["']/i.test(svg) || /stroke\s*:\s*(?!none)[^;"']+/i.test(svg);
}

const unsafeValue = (v) => /url\(\s*['"]?(?!#)/i.test(v) || /javascript:|data:|https?:|\/\//i.test(v);

/** style="a-b:c;d:e" → { aB: 'c', d: 'e' } (o null si trae algo que carga recursos). */
function styleObject(v) {
  if (unsafeValue(v)) return null;
  const out = {};
  for (const part of v.split(';')) {
    const i = part.indexOf(':');
    if (i < 1) continue;
    const key = camel(part.slice(0, i).trim());
    const val = part.slice(i + 1).trim();
    if (!/^[a-zA-Z]+$/.test(key) || !val) continue;
    out[key] = val;
  }
  return out;
}

const attrJsx = (name, value) => (/^[^"{}\\\n\r<>]*$/.test(value) ? `${name}="${value}"` : `${name}={${JSON.stringify(value)}}`);

/**
 * El markup de un SVG → JSX seguro, o null si no sirve.
 * @param {string} markup
 * @returns {string | null} el JSX del <svg> (con {...props} en la raíz)
 */
export function svgToJsx(markup) {
  const src = String(markup ?? '').replace(/^﻿/, '').trim();
  if (!src || src.length > SVG_MAX_BYTES || !/<svg[\s>]/i.test(src)) return null;
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/g;
  const stack = [];
  const out = [];
  let m;
  let seenRoot = false;
  while ((m = re.exec(src)) !== null) {
    if (m[5] !== undefined) { if (m[5].trim()) return null; continue; } // texto: un <text> no se acepta
    if (m[2] === undefined) continue; // comentario, ?xml, DOCTYPE
    const [, closing, nameRaw, attrsRaw, selfClose] = m;
    const name = nameRaw;
    if (!ALLOWED.has(name)) return null;
    if (closing) {
      if (stack.pop() !== name) return null;
      out.push(`</${name}>`);
      continue;
    }
    if (!seenRoot && name !== 'svg') return null;
    if (seenRoot && name === 'svg') return null; // svg anidado
    seenRoot = true;
    const attrs = [];
    for (const a of attrsRaw.matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
      const rawName = a[1];
      const value = a[2] ?? a[3] ?? '';
      // Un nombre de atributo raro (comillas, llaves, paréntesis…) no entra al JSX: se rechaza todo el SVG.
      if (!ATTR_NAME.test(rawName)) return null;
      if (/^on/i.test(rawName) || /^(href|src)$/i.test(rawName)) return null;
      if (SKIP_ATTR.test(rawName) || (name === 'svg' && SKIP_ROOT_ATTR.test(rawName))) continue;
      if (rawName === 'style') {
        const obj = styleObject(value);
        if (obj === null) return null;
        if (Object.keys(obj).length) attrs.push(`style={${JSON.stringify(obj)}}`);
        continue;
      }
      if (unsafeValue(value)) return null;
      attrs.push(attrJsx(ATTR_RENAME[rawName] ?? camel(rawName), value));
    }
    if (name === 'svg') attrs.push('{...props}');
    out.push(`<${name}${attrs.length ? ' ' + attrs.join(' ') : ''}${selfClose ? ' />' : '>'}`);
    if (!selfClose) stack.push(name);
  }
  if (stack.length > 0 || !seenRoot) return null;
  return out.join('\n');
}

/**
 * El componente `SignatureArt` desde el SVG del cliente, o null (sin trazos, o con algo que no se acepta).
 * @param {string} markup
 * @returns {{ path: string, content: string } | null}
 */
export function signatureArtFile(markup) {
  if (!hasStrokes(markup)) return null;
  const jsx = svgToJsx(markup);
  if (!jsx) return null;
  const body = jsx.split('\n').map((l) => `    ${l}`).join('\n');
  return {
    path: SIGNATURE_ART_PATH,
    content: [
      "import type { SVGProps } from 'react';",
      '',
      '// Escrito por Wyrd desde el SVG que subió el cliente (solo formas simples con trazos, sin scripts ni recursos externos). No lo edites.',
      "export function SignatureArt(props: SVGProps<SVGSVGElement>) {",
      '  return (',
      body,
      '  );',
      '}',
      '',
      'export default SignatureArt;',
      '',
    ].join('\n'),
  };
}
