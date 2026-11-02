import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { owlColorsFor, OWL_COLORS_BY_THEME } from './owlTheme';
import NebuLoader, { NEBU_LOADER_THEMED } from './NebuLoader';
import LoadingSquares from './LoadingSquares';

describe('colores del búho 3D por tema', () => {
  it('claro no cambia nada (el búho de siempre); oscuro lleva armadura roja y acento blanco', () => {
    expect(owlColorsFor('light')).toEqual({});
    const dark = owlColorsFor('dark');
    expect(dark).toMatchObject({ armor: '#D62828', visor: '#050506', glow: '#FF2A3A', white: '#F4F4F7' });
    expect(dark.panel).toBe('#7A1616');
  });

  it('lo que se pasa a mano gana sobre el tema, color por color', () => {
    expect(owlColorsFor('dark', { armor: '#00FF00' })).toMatchObject({ armor: '#00FF00', glow: '#FF2A3A' });
    expect(owlColorsFor('light', { glow: '#123456' })).toEqual({ glow: '#123456' });
    expect(OWL_COLORS_BY_THEME.dark.armor).toBe('#D62828');                // la tabla no se muta
  });
});

describe('búhos de carga con el color del tema', () => {
  it('NebuLoader sin color usa el del tema (con respaldo al blanco de siempre); con color explícito, ese', () => {
    const { container } = render(<><NebuLoader delay={0} /><NebuLoader delay={0} color="#00FF00" /></>);
    const [themed, explicit] = Array.from(container.querySelectorAll('svg')) as SVGElement[];
    expect(NEBU_LOADER_THEMED).toBe('var(--nebu-owl, #E8E8E8)');
    expect(themed.style.fill).toBe('var(--nebu-owl, #E8E8E8)');
    expect(explicit.style.fill).toBe('rgb(0, 255, 0)');
  });

  it('LoadingSquares sin color usa el del tema', () => {
    const { container } = render(<LoadingSquares />);
    const square = container.querySelector('span span') as HTMLElement;
    expect(square.style.background).toContain('var(--nebu-owl');
  });
});
