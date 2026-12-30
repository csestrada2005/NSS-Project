import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'src/neoPaper.css'), 'utf8');

// Guardas del sistema visual limpio estilo nebustudio.com (UI1): nada se sale del CRM/Wyrd, sin !important, y las reglas de color quedan fijas.
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const blocks = [...noComments.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] }));

const ALLOWED = [
  /^:root\[data-theme="light"\] :is\(\.nebu-crm, \.wyrd-root, \.nebu-modal, \.forge-chat, \.np-auth, \.np-menu, \.np-toaster\)$/,
  /^:root:not\(\[data-theme="light"\]\) :is\(\.nebu-crm, \.wyrd-root, \.nebu-modal, \.forge-chat, \.np-auth, \.np-menu, \.np-toaster\)$/,
  /^:root:not\(\[data-theme="light"\]\) \.forge-chat$/,
  /^:root\[data-theme="light"\] :is\(\.nebu-crm, \.wyrd-root, \.nebu-modal\) /,
  /^:root\[data-theme="light"\] \.forge-chat /,
  /^:root\[data-theme="light"\] \.np-auth$/,
  /^:is\(\.nebu-crm, \.wyrd-root, \.nebu-modal\) /,
  /^\.nebu-modal \.nebu-cta/,
  /^\.forge-chat /,
  /^\.np-auth( |$|:)/,
  /^\.np-menu( |$)/,
  /^\.np-toaster /,
  /^:is\(\.nebu-crm, \.wyrd-root\) /,
  /^(from|to)$/,
  /^:is\(\.nebu-crm, \.wyrd-root, \.nebu-modal, \.forge-chat\)$/,
];

describe('neoPaper.css', () => {
  it('hay reglas (el análisis del archivo funciona)', () => {
    expect(blocks.length).toBeGreaterThan(25);
  });

  it('TODA regla cuelga del CRM, de Wyrd, de sus ventanas o de su chat: nada global que se escape a otras pantallas', () => {
    const outside = blocks.filter((b) => b.selector.split(',').some((s) => !ALLOWED.some((re) => re.test(s.trim()))));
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

  it('las páginas de entrada (login, rol, pendiente) llevan el búho como máscara de la imagen real, en Archivo Black y Hind', () => {
    expect(css).toMatch(/\.np-auth \.np-owl \{[^}]*mask: url\("\/logo\.png"\)/);
    expect(css).toMatch(/\.np-auth \.np-title \{[^}]*font-family: "Archivo Black"/);
    expect(css).toMatch(/\.np-auth \{[^}]*font-family: "Hind"/);
    expect(css).toMatch(/\.np-owl-lg \{ width: min\(14\.5rem/);
    expect(css).toMatch(/\.np-auth \.np-chip\[data-on="true"\]/);
  });

  it('claro: papel cálido, superficies limpias y rojo de Nebu', () => {
    const light = blocks.find((b) => b.selector.startsWith(':root[data-theme="light"] :is('))!.body;
    expect(light).toMatch(/--np-paper: #F5F2EF/);
    expect(light).toMatch(/--np-surface: #FFFFFF/);
    expect(light).toMatch(/--np-red: #D62828/);
  });

  it('oscuro (Estudio Editorial NEBU, 0px): noche exacta #0D0B0B, superficie #141111, borde sutil #231E1E, hueso y rojo de marca', () => {
    const dark = blocks.find((b) => b.selector.startsWith(':root:not([data-theme="light"]) :is('))!.body;
    expect(dark).toMatch(/--np-paper: #0D0B0B/);
    expect(dark).toMatch(/--np-surface: #141111/);
    expect(dark).toMatch(/--np-ink: #231E1E/);
    expect(dark).toMatch(/--np-red: #D62828/);
    expect(dark).toMatch(/--np-text: #F3EEE6/);
  });

  it('sin bordes gruesos ni sombras duras desplazadas en tarjetas y botones, esquinas rectas 0px y respeta reducir movimiento', () => {
    expect(css).not.toMatch(/box-shadow:\s*4px 4px 0/);
    expect(css).not.toMatch(/box-shadow:\s*\.28rem \.28rem 0/);
    expect(css).toMatch(/border-radius: 0px/);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
  });
});
