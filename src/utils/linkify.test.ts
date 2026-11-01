import { describe, it, expect } from 'vitest';
import { linkify } from './linkify';

describe('linkify', () => {
  it('texto sin enlaces queda como un solo trozo (también vacío)', () => {
    expect(linkify('hola equipo')).toEqual([{ type: 'text', text: 'hola equipo' }]);
    expect(linkify('')).toEqual([{ type: 'text', text: '' }]);
  });

  it('separa el enlace del texto y deja fuera el punto o la coma de la frase', () => {
    expect(linkify('mira https://nebu.mx/a?b=1, gracias.')).toEqual([
      { type: 'text', text: 'mira ' },
      { type: 'link', text: 'https://nebu.mx/a?b=1', href: 'https://nebu.mx/a?b=1' },
      { type: 'text', text: ',' },
      { type: 'text', text: ' gracias.' },
    ]);
  });

  it('varios enlaces; http también vale', () => {
    const r = linkify('http://a.com y https://b.com');
    expect(r.filter((p) => p.type === 'link')).toHaveLength(2);
  });

  it('esquemas peligrosos o sin http(s) jamás se vuelven enlace', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'ftp://x.com', 'www.sitio.com']) {
      expect(linkify(`ve a ${bad} ya`).some((p) => p.type === 'link')).toBe(false);
    }
  });

  it('el HTML se queda como texto (React lo escapa); un < corta la dirección', () => {
    const r = linkify('<img src=x onerror=alert(1)> https://ok.com<script>');
    expect(r.filter((p) => p.type === 'link').map((p) => (p as { href: string }).href)).toEqual(['https://ok.com/']);
    expect(r[0]).toEqual({ type: 'text', text: '<img src=x onerror=alert(1)> ' });
  });
});
