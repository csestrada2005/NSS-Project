import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RetoqueCard } from './RetoqueCard';
import { pickPersistedMeta } from '@/services/ChatPersistenceService';
import type { CloseCard } from './types';

const steps = ['Leyendo tu sitio', 'Cambiando el botón Arma tu pedido con un texto bien largo que antes se cortaba con puntos suspensivos', 'Guardando los cambios'];
const kinds = ['read', 'change', 'save'];
const card: CloseCard = {
  changes: [{ where: 'Inicio', what: 'El botón ahora dice Pide ya' }], extras: ['IA: se creó la función «dudas»'], layout: ['en celular «Título» se sale de la pantalla'], canUndo: true, testGoal: 'lo que acabas de cambiar',
};

describe('RetoqueCard (E4)', () => {
  it('lista lo que cambió, lo de IA/base y lo que quedó mal; pasos plegados en una línea con segundos', () => {
    render(<RetoqueCard text="Listo." card={card} steps={steps} kinds={kinds} seconds={41} />);
    const rows = screen.getByTestId('retoque-changes').textContent ?? '';
    expect(rows).toContain('Inicio · El botón ahora dice Pide ya');
    expect(rows).toContain('IA: se creó la función «dudas»');
    expect(screen.getByTestId('retoque-layout').textContent).toContain('en celular «Título» se sale de la pantalla');
    expect(screen.getByText(/3 pasos · 41 s|3 steps · 41 s/)).toBeTruthy();
  });
  it('los pasos no se recortan con «…» y llevan ícono por tipo', () => {
    const { container } = render(<RetoqueCard text="Listo." card={card} steps={steps} kinds={kinds} seconds={5} />);
    expect(container.textContent).toContain(steps[1]);
    expect(container.textContent).not.toContain('…');
    expect([...container.querySelectorAll('[data-step-kind]')].map((e) => e.getAttribute('data-step-kind'))).toEqual(['read', 'change', 'save']);
  });
  it('Deshacer y Probar el flujo llaman a su acción; sin permiso no aparecen', () => {
    const onUndo = vi.fn(); const onProbe = vi.fn();
    const { rerender } = render(<RetoqueCard text="x" card={card} steps={[]} onUndo={onUndo} onProbe={onProbe} />);
    fireEvent.click(screen.getByTestId('retoque-undo'));
    fireEvent.click(screen.getByTestId('retoque-probe'));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onProbe).toHaveBeenCalledWith('lo que acabas de cambiar');
    rerender(<RetoqueCard text="x" card={{ ...card, canUndo: false, testGoal: undefined }} steps={[]} onUndo={onUndo} onProbe={onProbe} />);
    expect(screen.queryByTestId('retoque-undo')).toBeNull();
    expect(screen.queryByTestId('retoque-probe')).toBeNull();
  });
  it('si el retoque falló: una frase, sin Deshacer ni lista de cambios, pero con el historial (P2)', () => {
    const open = vi.fn();
    render(<RetoqueCard text="" card={{ changes: [], extras: [], layout: [], failed: 'No se pudo aplicar el cambio. No se guardó nada.' }} steps={[]} onUndo={() => {}} onOpenHistory={open} />);
    expect(screen.getByTestId('retoque-card').getAttribute('data-failed')).toBe('true');
    expect(screen.getByText(/No se guardó nada/)).toBeTruthy();
    expect(screen.queryByTestId('retoque-undo')).toBeNull();
    expect(screen.queryByTestId('retoque-changes')).toBeNull();
    screen.getByTestId('retoque-history').click();
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('persistencia de la tarjeta (sobrevive a recargar)', () => {
  it('closeCard, stepKinds y los pasos se guardan con el mensaje', () => {
    const meta = pickPersistedMeta({ role: 'assistant', content: 'Listo.', stepsSnapshot: steps, stepKinds: kinds, closeCard: card, durationSeconds: 41 });
    expect(meta).toMatchObject({ stepsSnapshot: steps, stepKinds: kinds, closeCard: card, durationSeconds: 41 });
    expect(JSON.parse(JSON.stringify(meta)).closeCard).toEqual(card);
  });
});
