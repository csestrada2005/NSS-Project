import { describe, expect, it, vi } from 'vitest';
import { act, render, renderHook } from '@testing-library/react';
import { WyrdOwlBot, useWyrdOwlState } from './WyrdOwlBot';

// Búho de Wyrd (2026-10-13): en la barra del chat (cabeza) y en la pantalla
// de generación (cuerpo completo).

describe('Búho de Wyrd', () => {
  it('la cabeza no trae alas ni cuerpo; el completo sí', () => {
    const head = render(<WyrdOwlBot variant="head" state="idle" />);
    expect(head.container.querySelector('.wing-l')).toBeNull();
    expect(head.container.querySelector('.core')).toBeNull();
    const full = render(<WyrdOwlBot variant="full" state="flying" />);
    expect(full.container.querySelector('.wing-l')).not.toBeNull();
    expect(full.container.querySelector('svg')?.getAttribute('data-state')).toBe('flying');
  });

  it('lo que hace el sistema manda; si no hace nada y se teclea, escucha', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ a }) => useWyrdOwlState(a), {
      initialProps: { a: 'idle' as 'idle' | 'reading' },
    });
    expect(result.current.state).toBe('idle');
    act(() => result.current.onType());
    expect(result.current.state).toBe('listening');
    rerender({ a: 'reading' });
    expect(result.current.state).toBe('reading');
    rerender({ a: 'idle' });
    act(() => { vi.advanceTimersByTime(1300); });
    expect(result.current.state).toBe('idle');
    vi.useRealTimers();
  });
});
