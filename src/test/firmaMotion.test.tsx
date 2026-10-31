import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { KIT_PIECES } from '../services/kits/catalog.js';

// 6E · E-D: LineReveal y StrokeDraw se prueban TAL COMO las copia Wyrd (código del catálogo escrito en una carpeta de pruebas).
const DIR = path.resolve(__dirname, '.generated-kits');
type Mod = Record<string, any>;
const mods: Record<string, Mod> = {};
let reducedMotion = false;

// Un IntersectionObserver controlable: la prueba decide cuándo la pieza «entra en pantalla».
const observers: { cb: (e: { isIntersecting: boolean }[]) => void; disconnect: ReturnType<typeof vi.fn> }[] = [];
class FakeIO {
  disconnect = vi.fn();
  constructor(cb: (e: { isIntersecting: boolean }[]) => void) { observers.push({ cb, disconnect: this.disconnect }); }
  observe() {}
  unobserve() {}
}

beforeAll(async () => {
  for (const p of KIT_PIECES.filter((x) => x.id === 'firma/usePrefersReducedMotion' || x.id === 'firma/LineReveal' || x.id === 'firma/StrokeDraw')) {
    const file = path.join(DIR, p.path.replace(/^src\/kits\//, ''));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, p.content);
  }
  for (const name of ['LineReveal', 'StrokeDraw']) {
    const rel = `./.generated-kits/firma/${name}.tsx`;
    mods[name] = await import(/* @vite-ignore */ rel);
  }
});

const setup = (reduced: boolean) => {
  reducedMotion = reduced;
  observers.length = 0;
  window.matchMedia = ((q: string) => ({ matches: reducedMotion, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  (globalThis as any).IntersectionObserver = FakeIO;
};
afterEach(() => cleanup());

const POINTS = [{ x: 12, y: 50, label: 'Salud', href: '#areas-1' }, { x: 50, y: 52, label: 'Auto', href: '#areas-3' }];

describe('firma/LineReveal', () => {
  it('empieza recortada, se revela UNA vez al entrar en pantalla (y deja de observar), con los puntos solo después', () => {
    setup(false);
    const { LineReveal } = mods.LineReveal;
    const { container, queryAllByRole } = render(<LineReveal src="/linea.webp" alt="La línea de vida" points={POINTS} />);
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.style.clipPath).toBe('inset(0 100% 0 0)');
    expect(img.style.transition).toContain('1.6s');
    expect(queryAllByRole('link')).toHaveLength(0);
    act(() => observers[0].cb([{ isIntersecting: true }]));
    expect(img.style.clipPath).toBe('inset(0 0 0 0)');
    expect(observers[0].disconnect).toHaveBeenCalled(); // una sola vez: no sigue observando
    const links = queryAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual(['Salud', 'Auto']);
    expect((links[0] as HTMLElement).style.left).toBe('12%');
  });

  it('con «reducir movimiento» se ve completa y quieta desde el inicio (sin transición)', () => {
    setup(true);
    const { LineReveal } = mods.LineReveal;
    const { container } = render(<LineReveal src="/linea.webp" alt="La línea de vida" />);
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.style.clipPath).toBe('inset(0 0 0 0)');
    expect(img.style.transition).toBe('none');
  });

  it('sin puntos no pinta zonas tocables', () => {
    setup(true);
    const { LineReveal } = mods.LineReveal;
    const { queryAllByRole } = render(<LineReveal src="/linea.webp" alt="x" />);
    expect(queryAllByRole('link')).toHaveLength(0);
  });
});

describe('firma/StrokeDraw', () => {
  const svg = (
    <svg viewBox="0 0 10 10"><path id="p" d="M0 0L10 10" stroke="red" /></svg>
  );
  it('esconde el trazo y lo dibuja una vez al entrar en pantalla', () => {
    setup(false);
    // jsdom no mide trazos: se da un largo al elemento.
    (window as any).SVGElement.prototype.getTotalLength = () => 120;
    const { StrokeDraw } = mods.StrokeDraw;
    const { container } = render(<StrokeDraw>{svg}</StrokeDraw>);
    const path = container.querySelector('#p') as SVGPathElement;
    expect(path.style.strokeDasharray).toBe('120');
    expect(path.style.strokeDashoffset).toBe('120');
    act(() => observers[0].cb([{ isIntersecting: true }]));
    expect(path.style.strokeDashoffset).toBe('0');
    expect(observers[0].disconnect).toHaveBeenCalled();
    delete (window as any).SVGElement.prototype.getTotalLength;
  });

  it('con «reducir movimiento» no toca el dibujo: se ve completo y quieto', () => {
    setup(true);
    (window as any).SVGElement.prototype.getTotalLength = () => 120;
    const { StrokeDraw } = mods.StrokeDraw;
    const { container } = render(<StrokeDraw>{svg}</StrokeDraw>);
    const path = container.querySelector('#p') as SVGPathElement;
    expect(path.style.strokeDasharray).toBe('');
    expect(path.style.strokeDashoffset).toBe('');
    delete (window as any).SVGElement.prototype.getTotalLength;
  });
});
