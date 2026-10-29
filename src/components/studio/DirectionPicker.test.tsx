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

describe('Elegir la propuesta (6D-4a)', () => {
  it('dos propuestas con su porqué y la frase fija en la reemplazada; sin nombres de dirección ni "ver otras"', () => {
    setForgeLang('es');
    const options = buildDirectionOptions({
      palette, aiDirections: [{ id: 'editorial-serif', why: 'Tu clínica pide calma.' }, { id: 'minimal-swiss', why: 'no debe verse' }],
    });
    const onChoose = vi.fn();
    render(<DirectionPicker proposal={{ brief, options, pool: [] }} onChoose={onChoose} />);
    // Solo la miniatura y su título: sin descripción bajo la tarjeta.
    expect(screen.queryByText('Tu clínica pide calma.')).toBeNull();
    expect(screen.getByText('Propuesta 1')).toBeTruthy();
    expect(screen.getByText('Propuesta 2')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByText(/^Una alternativa distinta:/)).toBeNull();
    expect(screen.getByText(/Elegante y clásica/)).toBeTruthy();
    // Ningún nombre de dirección, ningún "ver otras", ninguna etiqueta "Recomendada".
    for (const name of ['Editorial', 'Suiza', 'Cinematográfica', 'Orgánica', 'Geométrica', 'Recomendada']) expect(screen.queryByText(name)).toBeNull();
    expect(screen.queryByText(/^Ver otras/)).toBeNull();
    // La marca y su frase reales en las miniaturas.
    expect(screen.getAllByText('Fisio Norte').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button')[0]);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ id: 'editorial-serif' }));
  });

  it('siempre 2 propuestas aunque ninguna otra encaje', () => {
    setForgeLang('es');
    const options = buildDirectionOptions({
      palette, aiDirections: [{ id: 'editorial-serif', why: 'Calma.' }, { id: 'bold-geometric', why: 'no encaja' }],
      hints: { positioning: { price: 'premium' } }, energy: 'calm', background: 'light',
    });
    render(<DirectionPicker proposal={{ brief, options, pool: [] }} onChoose={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getByText('Dos propuestas armadas para tu negocio.')).toBeTruthy();
  });

  it('la firma del negocio ya no se muestra (solo las miniaturas)', () => {
    setForgeLang('es');
    const options = buildDirectionOptions({ palette, aiDirections: [{ id: 'editorial-serif', why: 'Calma.' }, { id: 'minimal-swiss', why: 'Orden.' }] });
    const withSig = { ...brief, composition: { protagonist: { kind: 'big_text', why: '' }, signature: { idea: 'Una línea de íconos de trazo continuo', source: 'el folleto', kit_piece: null }, function: { kind: 'contact_only', area: null }, later: [], sections: [] } } as unknown as DesignBrief;
    const { unmount } = render(<DirectionPicker proposal={{ brief: withSig, options, pool: [] }} onChoose={() => {}} />);
    expect(screen.queryByText(/Lo que hará único tu sitio/)).toBeNull();
    unmount();
    render(<DirectionPicker proposal={{ brief, options, pool: [] }} onChoose={() => {}} />);
    expect(screen.queryByText(/^Lo que hará único tu sitio:/)).toBeNull();
  });

  it('sin brief: las 7 al frente con colores provisionales', () => {
    setForgeLang('es');
    const options = buildDirectionOptions({ palette: null });
    render(<DirectionPicker proposal={{ brief: null, options, pool: [] }} onChoose={() => {}} />);
    expect(screen.getAllByText('Colores provisionales')).toHaveLength(7);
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

describe('Miniatura = forma de portada elegida (6D-4b)', () => {
  it('con forma elegida dibuja ESA forma; sin ella, la portada de la dirección', () => {
    const [o] = buildDirectionOptions({ palette });
    const brandBrief = { brandName: 'Parkeame', tagline: 'Entra. Sal.', photoUrl: 'https://x/a.jpg' };
    const { container, unmount } = render(<DirectionThumb option={{ ...o, heroForm: 'color_block' }} brief={brandBrief} />);
    expect(container.querySelector('[data-hero-layout]')?.getAttribute('data-hero-layout')).toBe('color-block-uppercase');
    expect(container.querySelector('img')).toBeNull();
    unmount();
    const withPhoto = render(<DirectionThumb option={{ ...o, heroForm: 'full_bleed' }} brief={brandBrief} />);
    expect(withPhoto.container.querySelector('img')).not.toBeNull();
    withPhoto.unmount();
    const plain = render(<DirectionThumb option={o} brief={brandBrief} />);
    expect(plain.container.querySelector('[data-hero-layout]')?.getAttribute('data-hero-layout')).toBe(DIRECTIONS[o.id].versions[1].hero.layout);
  });
});
