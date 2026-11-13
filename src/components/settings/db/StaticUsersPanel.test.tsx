import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const plat = vi.hoisted(() => ({ staticAuthStatus: vi.fn(), staticAuthUsers: vi.fn(), staticAuthSetSignup: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: toast }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), lang: 'es' }) }));
vi.mock('../../brand/LoadingSquares', () => ({ default: () => <span>cargando</span> }));

import { StaticUsersPanel } from './StaticUsersPanel';

const users = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ email: `u${from + i}@x.test`, created_at: '2026-11-01T10:00:00Z', last_sign_in_at: i === 0 ? null : '2026-11-10T10:00:00Z' }));
beforeEach(() => {
  vi.clearAllMocks();
  plat.staticAuthStatus.mockResolvedValue({ enabled: true, signupOpen: true });
  plat.staticAuthUsers.mockResolvedValue({ users: users(2), total: 2, page: 1, perPage: 50 });
  plat.staticAuthSetSignup.mockResolvedValue(false);
});

describe('StaticUsersPanel (D3)', () => {
  it('cuentas apagadas: lo dice y no pide la lista', async () => {
    plat.staticAuthStatus.mockResolvedValue({ enabled: false, signupOpen: true });
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('staticAuth.off')).toBeTruthy();
    expect(plat.staticAuthUsers).not.toHaveBeenCalled();
  });

  it('cuentas encendidas: cuántos usuarios hay y la lista de solo lectura (correo, registro, último acceso; «Nunca» si no ha entrado)', async () => {
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('staticAuth.total:{"count":2}')).toBeTruthy();
    expect(screen.getByText('u0@x.test')).toBeTruthy();
    expect(screen.getByText('u1@x.test')).toBeTruthy();
    expect(screen.getByText('staticAuth.never')).toBeTruthy();               // u0 nunca ha entrado
    expect(screen.queryByText('staticAuth.prev')).toBeNull();                 // una sola página: sin paginador
    expect(screen.queryByRole('button', { name: /borrar|delete/i })).toBeNull();   // no se borran usuarios aquí
  });

  it('más de 50: pagina de 50 en 50', async () => {
    plat.staticAuthUsers.mockImplementation(async (_p: string, page: number) => ({ users: users(page === 1 ? 50 : 20, page === 1 ? 0 : 50), total: 70, page, perPage: 50 }));
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('u49@x.test')).toBeTruthy();
    fireEvent.click(screen.getByText('staticAuth.next'));
    expect(await screen.findByText('u69@x.test')).toBeTruthy();
    expect(plat.staticAuthUsers).toHaveBeenLastCalledWith('p1', 2);
    expect((screen.getByText('staticAuth.next') as HTMLButtonElement).disabled).toBe(true);
  });

  it('el interruptor de registro cambia con lo que Supabase confirmó; si falla avisa y el interruptor se queda como estaba', async () => {
    render(<StaticUsersPanel projectId="p1" />);
    const sw = (await screen.findByRole('switch')) as HTMLInputElement;
    expect(sw.checked).toBe(true);
    fireEvent.click(sw);
    await waitFor(() => expect(plat.staticAuthSetSignup).toHaveBeenCalledWith('p1', false));
    await waitFor(() => expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(false));
    plat.staticAuthSetSignup.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticAuth.signupFailed'));
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(false);
  });

  it('si no se puede leer el estado no adivina', async () => {
    plat.staticAuthStatus.mockResolvedValue(null);
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('staticAuth.unknown')).toBeTruthy();
  });

  it('cuando el chat enciende las cuentas vuelve a leer', async () => {
    plat.staticAuthStatus.mockResolvedValue({ enabled: false, signupOpen: true });
    render(<StaticUsersPanel projectId="p1" />);
    await screen.findByText('staticAuth.off');
    plat.staticAuthStatus.mockResolvedValue({ enabled: true, signupOpen: true });
    window.dispatchEvent(new Event('wyrd:site-db-changed'));
    expect(await screen.findByText('u0@x.test')).toBeTruthy();
  });
});
