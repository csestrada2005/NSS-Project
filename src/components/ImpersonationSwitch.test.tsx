import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getMarker: vi.fn(), getTestAccounts: vi.fn(), startImpersonation: vi.fn(), stopImpersonation: vi.fn() }));
const auth = vi.hoisted(() => ({ isAdmin: true, email: 'admin@x.com' }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/services/impersonation', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ isAdmin: auth.isAdmin, user: { email: auth.email } }) }));

import { ImpersonationSwitch, ImpersonationBanner } from './ImpersonationSwitch';

beforeEach(() => {
  vi.clearAllMocks();
  auth.isAdmin = true; auth.email = 'admin@x.com';
  svc.getMarker.mockReturnValue(null);
  svc.getTestAccounts.mockResolvedValue([{ email: 'p+vendedor@x.com', name: 'PRUEBA vendedor', role: 'vendedor' }, { email: 'p+dev@x.com', name: 'PRUEBA dev', role: 'dev' }]);
  svc.startImpersonation.mockResolvedValue(true);
});

describe('ImpersonationSwitch', () => {
  it('el admin ve el selector con «Yo (admin)» y las cuentas de prueba con su rol; al elegir una entra a ella', async () => {
    render(<ImpersonationSwitch />);
    const select = await screen.findByLabelText('Ver como');
    expect(screen.getByText('Yo (admin)')).toBeTruthy();
    expect(screen.getByText('PRUEBA vendedor · vendedor')).toBeTruthy();
    fireEvent.change(select, { target: { value: 'p+dev@x.com' } });
    await waitFor(() => expect(svc.startImpersonation).toHaveBeenCalledWith('p+dev@x.com'));
  });

  it('quien no es admin NO ve el selector ni pide las cuentas', () => {
    auth.isAdmin = false;
    render(<ImpersonationSwitch />);
    expect(screen.queryByLabelText('Ver como')).toBeNull();
    expect(svc.getTestAccounts).not.toHaveBeenCalled();
  });

  it('puerta apagada (el servidor no da cuentas): no se pinta nada', async () => {
    svc.getTestAccounts.mockResolvedValue([]);
    render(<ImpersonationSwitch />);
    await waitFor(() => expect(svc.getTestAccounts).toHaveBeenCalled());
    expect(screen.queryByLabelText('Ver como')).toBeNull();
  });

  it('si no se pudo entrar, avisa y deja el selector usable', async () => {
    svc.startImpersonation.mockResolvedValue(false);
    render(<ImpersonationSwitch />);
    fireEvent.change(await screen.findByLabelText('Ver como'), { target: { value: 'p+dev@x.com' } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo cambiar de cuenta.'));
    expect((screen.getByLabelText('Ver como') as HTMLSelectElement).disabled).toBe(false);
  });
});

describe('ImpersonationBanner', () => {
  it('con la marca y la sesión de esa cuenta: franja con su correo y «Volver a Admin»', () => {
    svc.getMarker.mockReturnValue({ as: 'p+dev@x.com' });
    auth.isAdmin = false; auth.email = 'P+Dev@x.com';
    render(<ImpersonationBanner />);
    expect(screen.getByTestId('imp-banner').textContent).toContain('p+dev@x.com');
    fireEvent.click(screen.getByText('Volver a Admin'));
    expect(svc.stopImpersonation).toHaveBeenCalled();
  });

  it('sin marca, o con una marca que no es la sesión actual (resto viejo), no se muestra', () => {
    render(<ImpersonationBanner />);
    expect(screen.queryByTestId('imp-banner')).toBeNull();
    svc.getMarker.mockReturnValue({ as: 'p+dev@x.com' });
    render(<ImpersonationBanner />);                       // la sesión es admin@x.com
    expect(screen.queryByTestId('imp-banner')).toBeNull();
  });
});
