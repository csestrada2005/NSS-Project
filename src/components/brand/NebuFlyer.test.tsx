import { describe, expect, it, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { NebuFlyer } from './NebuFlyer';

// El búho de Wyrd paseando (2026-10-12): decorativo, nunca tapa clics; vuela
// sólo con trabajo, escucha cuando el usuario escribe y con "reducir
// movimiento" se queda posado.

afterEach(() => vi.unstubAllGlobals());

const owlState = (c: HTMLElement) => (c.querySelector('[data-state]') as HTMLElement).dataset.state;

describe('NebuFlyer', () => {
  it('es decorativo y usa el búho de Wyrd', () => {
    const { container } = render(<div><NebuFlyer size={40} active={false} /></div>);
    const flyer = container.querySelector('.nebu-flyer') as HTMLElement;
    expect(flyer.getAttribute('aria-hidden')).toBe('true');
    expect(flyer.style.width).toBe('40px');
    expect(owlState(container)).toBe('idle');
  });

  it('vuela con trabajo y escucha cuando el usuario escribe', () => {
    const { container, rerender } = render(<div><NebuFlyer active /></div>);
    expect(owlState(container)).toBe('flying');
    rerender(<div><NebuFlyer active={false} listening /></div>);
    expect(owlState(container)).toBe('listening');
  });

  it('con "reducir movimiento" no vuela aunque haya trabajo', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'), media: q, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }) as MediaQueryList);
    const { container } = render(<div><NebuFlyer active /></div>);
    expect((container.querySelector('.nebu-flyer') as HTMLElement).dataset.mode).toBe('perch');
    expect(owlState(container)).toBe('idle');
  });
});
