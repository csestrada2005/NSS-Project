import { describe, expect, it, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { NebuFlyer } from './NebuFlyer';

// Nebu volador (2026-10-12): decorativo, nunca tapa clics, y con "reducir
// movimiento" se queda posado.

afterEach(() => vi.unstubAllGlobals());

describe('NebuFlyer', () => {
  it('es decorativo: oculto a lectores de pantalla y con su tamaño', () => {
    const { container } = render(<div style={{ position: 'relative' }}><NebuFlyer size={40} /></div>);
    const flyer = container.querySelector('.nebu-flyer') as HTMLElement;
    expect(flyer.getAttribute('aria-hidden')).toBe('true');
    expect(flyer.style.width).toBe('40px');
    expect(flyer.querySelector('svg')).not.toBeNull();
  });

  it('con "reducir movimiento" se queda posado', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'), media: q, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }) as MediaQueryList);
    const { container } = render(<div><NebuFlyer /></div>);
    expect((container.querySelector('.nebu-flyer') as HTMLElement).dataset.mode).toBe('perch');
  });
});
