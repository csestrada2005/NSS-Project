import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// 6E-F · Y6: un guardado que da 500 / statement timeout se reintenta; si no se logra, el dueño ve un aviso con el nombre del archivo.
const upsert = vi.fn();
vi.mock('../services/SupabaseService', () => ({
  SupabaseService: { getInstance: () => ({ client: { from: () => ({ upsert, select: () => ({ eq: async () => ({ data: [], error: null }) }) }) } }) },
}));
const toastError = vi.fn();
vi.mock('../utils/wyrdToast', () => ({ wyrdToast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn(), message: vi.fn() } }));

import { useProjectFiles } from './useProjectFiles';

const TIMEOUT = { error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 };
const OK = { error: null, status: 201 };

async function saveAndWait(path: string) {
  const { result } = renderHook(() => useProjectFiles());
  await act(async () => { await result.current.loadFromSupabase('p1'); });
  await act(async () => { await result.current.saveFile(path, '{"name":"x"}'); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1500 + 500 + 1500 + 3000 + 100); });
}

beforeEach(() => {
  vi.useFakeTimers();
  upsert.mockReset();
  toastError.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('useProjectFiles · guardado con reintentos', () => {
  it('500 dos veces y luego OK → se guarda y no hay aviso', async () => {
    upsert.mockResolvedValueOnce(TIMEOUT).mockResolvedValueOnce(TIMEOUT).mockResolvedValue(OK);
    await saveAndWait('package.json');
    expect(upsert).toHaveBeenCalledTimes(3);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('siempre 500 → 4 intentos y un aviso visible con el nombre del archivo', async () => {
    upsert.mockResolvedValue(TIMEOUT);
    await saveAndWait('package.json');
    expect(upsert).toHaveBeenCalledTimes(4);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toContain('package.json');
  });

  it('un error que no se arregla reintentando (permiso, 4xx) falla de inmediato, con aviso', async () => {
    upsert.mockResolvedValue({ error: { code: '42501', message: 'row-level security' }, status: 403 });
    await saveAndWait('src/App.tsx');
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(String(toastError.mock.calls[0][0])).toContain('src/App.tsx');
  });
});
