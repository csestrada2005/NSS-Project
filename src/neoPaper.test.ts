import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'src/neoPaper.css'), 'utf8');

// Guardas del estilo «papel y tinta»: nada se sale del CRM/Wyrd, sin !important, y las reglas de color que pidió Samuel quedan fijas.
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const blocks = [...noComments.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] }));

const ALLOWED = [/^:root\[data-theme="light"\] :is\(\.nebu-crm, \.wyrd-root, \.nebu-modal, \.forge-chat, \.np-auth, \.np-menu, \.np-toaster\)$/, /^:root:not\(\[data-theme="light"\]\) :is\(\.nebu-crm, \.wyrd-root, \.nebu-modal, \.forge-chat, \.np-auth, \.np-menu, \.np-toaster\)$/,
  /^:root:not\(\[data-theme="light"\]\) \.forge-chat$/, /^:is\(\.nebu-crm, \.wyrd-root, \.nebu-modal\) /, /^\.nebu-modal \.nebu-cta/, /^\.forge-chat /, /^\.np-auth( |$|:)/, /^\.np-menu( |$)/, /^\.np-toaster /, /^:is\(\.nebu-crm, \.wyrd-root\) /, /^(from|to)$/, /^:is\(\.nebu-crm, \.wyrd-root, \.nebu-modal, \.forge-chat\)$/];

describe('neoPaper.css', () => {
  it('hay reglas (el análisis del archivo funciona)', () => {
    expect(blocks.length).toBeGreaterThan(25);
  });

  it('TODA regla cuelga del CRM, de Wyrd, de sus ventanas o de su chat: nada global que se escape a otras pantallas', () => {
    const outside = blocks.filter((b) => b.selector.split(',').some((s) => !ALLOWED.some((re) => re.test(s.trim()))));
    // Las listas con coma dentro de :is(...) no se parten; las de nivel superior sí y cada parte debe pertenecer a un ámbito válido.
    const real = outside.filter((b) => !ALLOWED.some((re) => re.test(b.selector)) && !b.selector.split(/,(?![^(]*\))/).every((s) => ALLOWED.some((re) => re.test(s.trim()))));
    expect(real.map((b) => b.selector)).toEqual([]);
  });

  it('no usa !important y no toca html, body ni elementos sueltos', () => {
    expect(noComments).not.toMatch(/!important/);
    for (const b of blocks) expect(b.selector).not.toMatch(/^(html|body|button|input|select|textarea|\*)\b/);
  });

  it('el estilo no cubre casilleros, interruptores ni selectores de archivo, y deja fuera el cuadro de escribir del chat y el editor de código', () => {
    for (const bit of ['[type="checkbox"]', '[type="radio"]', '[type="file"]', '.typebar *', '.monaco-editor *']) expect(css).toContain(bit);
  });

  it('las páginas de entrada (login, rol, pendiente) llevan el búho como máscara de la imagen real, en Archivo Black y Hind, y claro por defecto', () => {
    expect(css).toMatch(/\.np-auth \.np-owl \{[^}]*mask: url\("\/logo\.png"\)/);
    expect(css).toMatch(/\.np-auth \.np-title \{[^}]*font-family: "Archivo Black"/);
    expect(css).toMatch(/\.np-auth \{[^}]*font-family: "Hind"/);
    expect(css).toMatch(/\.np-owl-lg \{ width: min\(16rem/);                    // el búho del login: 256 px
    expect(css).toMatch(/\.np-auth \.np-chip\[data-on="true"\]/);               // la opción elegida se «hunde»
  });

  it('claro: papel cálido, tinta casi negra y rojo de Nebu (los de la landing)', () => {
    const light = blocks.find((b) => b.selector.startsWith(':root[data-theme="light"] :is('))!.body;
    expect(light).toMatch(/--np-paper: oklch\(95\.8% \.007 55\)/);
    expect(light).toMatch(/--np-ink: oklch\(9% 0 0\)/);
    expect(light).toMatch(/--np-red: oklch\(58% \.23 25\)/);
  });

  it('oscuro (2026-12-12, Samuel: A): paleta de nebustudio.com — noche, bordes y sombras café grisáceo (no rojos), texto hueso, rojo de marca sólo en lo principal', () => {
    const dark = blocks.find((b) => b.selector.startsWith(':root:not([data-theme="light"]) :is('))!.body;
    expect(dark).toMatch(/--np-paper: #0D0B0B/);
    expect(dark).toMatch(/--np-ink: #4A4240/);                              // bordes: ya no rojos
    expect(dark).toMatch(/--np-red: oklch\(58% \.23 25\)/);               // el mismo rojo que en claro
    expect(dark).toMatch(/--np-text: #F3EEE6/);                             // hueso
    expect(dark).toMatch(/--np-shadow-red: var\(--np-ink\)/);              // distinto del rojo del botón: si no, se funde con él
  });

  it('los botones se levantan al pasar el mouse y respetan «reducir movimiento»', () => {
    expect(css).toMatch(/translate\(-2px, -2px\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
  });
});
