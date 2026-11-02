import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';

// Samuel, 2026-11-02: una cuenta nueva (o una eliminada con la sesión aún abierta) se quedaba en «Cuenta en configuración» para siempre.
const h = vi.hoisted(() => ({
  authCb: { current: null as null | ((event: string, session: unknown) => void) },
  singleResults: [] as Array<{ data: unknown; error: unknown }>,
  exists: { data: null as unknown, error: null as unknown },
  signOut: vi.fn(),
}));

vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        auth: {
          onAuthStateChange: (cb: (event: string, session: unknown) => void) => { h.authCb.current = cb; return { data: { subscription: { unsubscribe: () => {} } } }; },
          getSession: async () => ({ data: { session: null } }),
          signOut: h.signOut,
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              single: async () => h.singleResults.shift() ?? { data: null, error: { code: 'PGRST116' } },
              maybeSingle: async () => h.exists,
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        }),
      },
    }),
  },
}));

import { AuthProvider, useAuth } from './AuthContext';

let seen: unknown = null;
function Probe() { seen = useAuth().profile; return null; }
const session = { user: { id: 'u1', email: 'nuevo@gmail.com' } };

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  h.singleResults = [];
  h.exists = { data: null, error: null };
  h.signOut.mockReset().mockResolvedValue(undefined);
  seen = null;
  localStorage.clear();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, href: '/' } });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const login = async () => {
  render(<AuthProvider><Probe /></AuthProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  await act(async () => { h.authCb.current!('SIGNED_IN', session); await vi.advanceTimersByTimeAsync(3100); });
};

describe('AuthProvider · perfil que tarda en existir', () => {
  it('si el perfil aún no está, reintenta solo y lo carga cuando aparece (sin quedarse en «configuración»)', async () => {
    // 1.ª petición (con su espera de 3 s) sin fila; después aparece
    h.singleResults = [{ data: null, error: { code: 'PGRST116' } }, { data: { id: 'u1', role: null, pending_role: null }, error: null }, { data: { id: 'u1', role: null, pending_role: null }, error: null }];
    await login();                                         // la 1.ª petición no encontró fila; el reintento (1 s después) sí
    expect(seen).toMatchObject({ id: 'u1' });
    expect(h.signOut).not.toHaveBeenCalled();
  });

  it('si la cuenta ya no existe (la eliminaron), tras los reintentos cierra la sesión', async () => {
    h.exists = { data: null, error: null };
    await login();
    await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
    expect(h.signOut).toHaveBeenCalled();
    expect(window.location.href).toBe('/login');
  });

  it('si la falla es de red (no se sabe si existe), NO cierra la sesión', async () => {
    h.exists = { data: null, error: { message: 'network' } };
    await login();
    await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
    expect(h.signOut).not.toHaveBeenCalled();
  });

  it('el perfil guardado de OTRA persona del mismo navegador no se hereda', async () => {
    localStorage.setItem('nebu_profile_cache', JSON.stringify({ role: 'admin', email: 'otra@gmail.com' }));
    await login();
    expect(seen).not.toMatchObject({ role: 'admin' });
  });
});
