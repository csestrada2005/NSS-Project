import { describe, expect, it, vi, beforeAll } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DirectionPicker } from './DirectionPicker';
import { setForgeLang } from '@/i18n/forge/lang';
import { buildDirectionOptions } from '@/utils/directionProposal.js';
import type { DesignBrief } from '@/services/DesignBriefService';

// Bloque 2b (2026-10-14): pantalla de elección de la dirección de arte.
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} } as never;
});

const palette = [
  { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' },
  { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' },
  { var: '--brand-muted', hsl: '30 10% 40%' },
];
const brief = { brand_name: 'Fisio Norte', tagline: 'Vuelve a moverte sin dolor' } as DesignBrief;

describe('Elegir la dirección', () => {
  it('dos recomendadas con su porqué, la frase fija en la reemplazada, y "ver otras 3"', async () => {
    setForgeLang('es');
    const options = buildDirectionOptions({
      palette, aiDirections: [{ id: 'editorial-serif', why: 'Tu clínica pide calma.' }, { id: 'minimal-swiss', why: 'no debe verse' }],
    });
    const onChoose = vi.fn();
    render(<DirectionPicker proposal={{ brief, options, pool: [] }} onChoose={onChoose} />);
    expect(screen.getByText('Tu clínica pide calma.')).toBeTruthy();
    expect(screen.queryByText('no debe verse')).toBeNull();
    expect(screen.getAllByText('Recomendada')).toHaveLength(2);
    expect(screen.getByText(/^Una alternativa distinta:/)).toBeTruthy();
    // La marca y su frase reales en las miniaturas.
    expect(screen.getAllByText('Fisio Norte').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Ver otras 3'));
    await waitFor(() => expect(screen.getByText('Ocultar las demás')).toBeTruthy());
    fireEvent.click(screen.getByText('Suiza'));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ id: 'minimal-swiss', recommended: false }));
  });

  it('una sola recomendada cuando ninguna otra encaja y es distinta: "Ver otras 4"', () => {
    setForgeLang('es');
    const options = buildDirectionOptions({
      palette, aiDirections: [{ id: 'editorial-serif', why: 'Calma.' }, { id: 'bold-geometric', why: 'no encaja' }],
      hints: { positioning: { price: 'premium' } }, energy: 'calm', background: 'light',
    });
    render(<DirectionPicker proposal={{ brief, options, pool: [] }} onChoose={() => {}} />);
    expect(screen.getAllByText('Recomendada')).toHaveLength(1);
    expect(screen.getByText('Ver otras 4')).toBeTruthy();
    expect(screen.getByText('Una propuesta para tu negocio. También puedes ver las demás.')).toBeTruthy();
    expect(screen.queryByText('no encaja')).toBeNull();
  });

  it('sin brief: las 5 al frente, sin recomendada, con colores provisionales', () => {
    setForgeLang('es');
    const options = buildDirectionOptions({ palette: null });
    render(<DirectionPicker proposal={{ brief: null, options, pool: [] }} onChoose={() => {}} />);
    expect(screen.queryByText('Recomendada')).toBeNull();
    expect(screen.queryByText(/^Ver otras/)).toBeNull();
    expect(screen.getAllByText('Colores provisionales')).toHaveLength(5);
    expect(screen.getByText('No pudimos preparar una propuesta, pero puedes elegir un estilo.')).toBeTruthy();
  });
});

import { DirectionThumb } from './DirectionThumb';
import { DIRECTIONS } from '@/services/design/directions.js';

describe('Miniatura = regla de portada (una sola definición en el catálogo)', () => {
  it('cada miniatura dibuja la portada que declara su dirección', () => {
    const options = buildDirectionOptions({ palette });
    for (const o of options) {
      const { container, unmount } = render(<DirectionThumb option={o} brief={{ brandName: 'Parkeame', tagline: 'Entra. Sal.' }} />);
      const el = container.querySelector('[data-hero-layout]');
      expect(el?.getAttribute('data-hero-layout'), o.id).toBe(DIRECTIONS[o.id].versions[1].hero.layout);
      unmount();
    }
  });
});
