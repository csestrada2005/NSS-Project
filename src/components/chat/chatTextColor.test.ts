import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// B4.1: el texto del chat es negro puro (claro) o blanco puro (oscuro): sin grises ni opacidad reducida en las variables de texto.
const css = (f: string) => readFileSync(resolve(__dirname, '../..', f), 'utf8');
const vars = (src: string) => [...src.matchAll(/--(?:fc-texto(?:-[23])?|crema):\s*([^;]+);/g)].map((m) => ({ name: m[0].split(':')[0], value: m[1].trim() }));

describe('color del texto del chat', () => {
  it('oscuro: todas las variables de texto son #fff', () => {
    for (const f of ['components/chat/forgeChat.css', 'neoPaper.css']) {
      const v = vars(css(f));
      expect(v.length).toBeGreaterThan(0);
      for (const x of v) expect(x.value, `${f} ${x.name}`).toMatch(/^#fff\b/);
    }
  });
  it('claro: todas las variables de texto son #000', () => {
    const m = css('index.css').match(/:root\[data-theme="light"\] \.forge-chat \{[^}]*\}/)![0];
    const v = vars(m);
    expect(v.map((x) => x.name).sort()).toEqual(['--crema', '--fc-texto', '--fc-texto-2', '--fc-texto-3']);
    for (const x of v) expect(x.value, x.name).toBe('#000');
  });
});
