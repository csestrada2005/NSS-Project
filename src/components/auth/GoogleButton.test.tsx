import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const signInWithIdToken = vi.hoisted(() => vi.fn());
vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ client: { auth: { signInWithIdToken } } }) } }));

describe('GoogleButton', () => {
  beforeEach(() => { vi.resetModules(); signInWithIdToken.mockReset(); delete (window as any).google; });

  it('sin ID de cliente muestra el botón de siempre', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    const { GoogleButton } = await import('./GoogleButton');
    const fb = vi.fn();
    render(<GoogleButton fallback={fb} />);
    fireEvent.click(screen.getByText('Entrar con Google'));
    expect(fb).toHaveBeenCalledTimes(1);
  });

  it('con Google cargado pinta el botón oficial y canjea el token por sesión', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'cid.apps.googleusercontent.com');
    let cb: (r: { credential: string }) => Promise<void> = async () => {};
    (window as any).google = { accounts: { id: { initialize: (o: any) => { cb = o.callback; }, renderButton: vi.fn() } } };
    signInWithIdToken.mockResolvedValue({ error: new Error('x') });
    const { GoogleButton } = await import('./GoogleButton');
    render(<GoogleButton fallback={vi.fn()} />);
    await waitFor(() => expect(screen.queryByText('Entrar con Google')).toBeNull());
    await cb({ credential: 'tok' });
    expect(signInWithIdToken).toHaveBeenCalledWith({ provider: 'google', token: 'tok' });
    await waitFor(() => expect(screen.getByText(/No se pudo entrar con Google/)).toBeTruthy());
  });
});
