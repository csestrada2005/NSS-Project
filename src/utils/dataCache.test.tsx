import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCachedState, setCacheOwner, clearDataCache } from './dataCache';

describe('useCachedState', () => {
  it('arranca con el valor inicial y guarda cada cambio', () => {
    const a = renderHook(() => useCachedState<string[] | null>('k', null));
    expect(a.result.current[0]).toBeNull();
    act(() => a.result.current[1](['x']));
    a.unmount();
    // «volver a la pantalla»: se ve lo último al instante, sin pasar por null
    const b = renderHook(() => useCachedState<string[] | null>('k', null));
    expect(b.result.current[0]).toEqual(['x']);
  });

  it('acepta una función, como useState', () => {
    const a = renderHook(() => useCachedState<number>('n', 1));
    act(() => a.result.current[1]((p) => p + 4));
    expect(renderHook(() => useCachedState<number>('n', 1)).result.current[0]).toBe(5);
  });

  it('claves distintas no se mezclan', () => {
    const a = renderHook(() => useCachedState<string>('uno', ''));
    act(() => a.result.current[1]('A'));
    expect(renderHook(() => useCachedState<string>('dos', '')).result.current[0]).toBe('');
  });

  it('cambiar de persona o cerrar sesión borra lo guardado', () => {
    setCacheOwner('ana');
    const a = renderHook(() => useCachedState<string>('k', 'vacío'));
    act(() => a.result.current[1]('de Ana'));
    setCacheOwner('ana');                                  // la misma persona: se conserva
    expect(renderHook(() => useCachedState<string>('k', 'vacío')).result.current[0]).toBe('de Ana');
    setCacheOwner('beto');                                 // otra persona: nada de lo de Ana
    expect(renderHook(() => useCachedState<string>('k', 'vacío')).result.current[0]).toBe('vacío');
    act(() => a.result.current[1]('x'));
    clearDataCache();
    expect(renderHook(() => useCachedState<string>('k', 'vacío')).result.current[0]).toBe('vacío');
  });
});
