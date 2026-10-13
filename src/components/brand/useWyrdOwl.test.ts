import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useWyrdOwl, type OwlPhase } from './useWyrdOwl';

// Búho 3D de Wyrd (2026-10-13): el estado lo decide este hook; el 3D sólo lo dibuja.

describe('Búho de Wyrd: estado', () => {
  it('lo que hace el sistema manda; si no hace nada y se teclea, escucha', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ a }) => useWyrdOwl(a), {
      initialProps: { a: 'idle' as OwlPhase },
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

  it('se duerme a los 60 s sin actividad y despierta al teclear', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useWyrdOwl('idle'));
    act(() => { vi.advanceTimersByTime(59_000); });
    expect(result.current.state).toBe('idle');
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(result.current.state).toBe('sleeping');
    act(() => result.current.onType());
    expect(result.current.state).toBe('listening');
    vi.useRealTimers();
  });
});
