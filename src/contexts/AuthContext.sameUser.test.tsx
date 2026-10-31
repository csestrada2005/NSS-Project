import { describe, it, expect, vi } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';

// N6 (2026-10-31): Supabase vuelve a avisar «sesión iniciada» cada vez que la pestaña recupera el foco. El mismo usuario no debe
// cambiar de objeto ni volver a pedir su perfil (eso recargaba /forge entero).
const { profileFetch, authCb } = vi.hoisted(() => ({
  profileFetch: vi.fn(),
  authCb: { current: null as null | ((event: string, session: unknown) => void) },
}));

vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        auth: {
          onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
            authCb.current = cb;
            return { data: { subscription: { unsubscribe: () => {} } } };
          },
          getSession: async () => ({ data: { session: null } }),
          signOut: async () => {},
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              single: async () => {
                profileFetch();
                return { data: { id: 'u1', role: 'admin', role_approved: true }, error: null };
              },
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        }),
      },
    }),
  },
}));

import { AuthProvider, useAuth } from './AuthContext';

describe('AuthProvider · mismo usuario al volver a la pestaña', () => {
  it('conserva el mismo objeto de usuario y no vuelve a pedir el perfil', async () => {
    const seen: unknown[] = [];
    function Probe() {
      const { user } = useAuth();
      if (user) seen.push(user);
      return null;
    }
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(authCb.current).not.toBeNull());

    await act(async () => { authCb.current!('SIGNED_IN', { user: { id: 'u1', email: 'a@b.c' } }); });
    await waitFor(() => expect(profileFetch).toHaveBeenCalledTimes(1));
    const first = seen.at(-1);

    // La pestaña recupera el foco: Supabase manda otro «SIGNED_IN» con un objeto nuevo y el mismo id.
    await act(async () => { authCb.current!('SIGNED_IN', { user: { id: 'u1', email: 'a@b.c' } }); });
    await act(async () => { authCb.current!('TOKEN_REFRESHED', { user: { id: 'u1', email: 'a@b.c' } }); });
    expect(profileFetch).toHaveBeenCalledTimes(1);
    expect(seen.at(-1)).toBe(first);
  });

  it('otro usuario sí recarga el perfil', async () => {
    render(<AuthProvider><div /></AuthProvider>);
    await waitFor(() => expect(authCb.current).not.toBeNull());
    profileFetch.mockClear();
    await act(async () => { authCb.current!('SIGNED_IN', { user: { id: 'u2' } }); });
    await waitFor(() => expect(profileFetch).toHaveBeenCalledTimes(1));
  });
});
