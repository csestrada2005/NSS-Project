import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getMyProjectCredit: vi.fn(), requestProjectCredits: vi.fn() }));
const wallet = vi.hoisted(() => ({ getBalance: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'dev' as string | null }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/services/CreditService', () => ({ CreditService: wallet }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, profile: { role: auth.role } }) }));
vi.mock('@/i18n/forge/useForgeLang', () => ({
  useForgeLang: () => ({ t: (key: string, p?: { amount?: string }) => ({ 'credits.project': `${p?.amount} créditos en este proyecto`, 'credits.request': 'Pedir más', 'credits.requested': 'Pedido enviado', 'credits.amount': `${p?.amount} créditos`, 'credits.freeBuild': 'gratis', 'chat.credits.unlimited': 'ilimitado' } as Record<string, string>)[key] ?? key }),
}));

import { CreditsBadge } from './CreditsBadge';

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'dev';
  svc.getMyProjectCredit.mockResolvedValue({ granted: 3000, balance: 1250 });
  svc.requestProjectCredits.mockResolvedValue(true);
  wallet.getBalance.mockResolvedValue({ balance: 5000, freePromptUsed: true, unlimited: false });
});

describe('CreditsBadge', () => {
  it('un desarrollador ve el saldo de ESTE proyecto, no el de su cartera', async () => {
    render(<CreditsBadge projectId="p1" />);
    expect(await screen.findByText('12.5 créditos en este proyecto')).toBeTruthy();
    expect(svc.getMyProjectCredit).toHaveBeenCalledWith('p1', 'me');
    expect(wallet.getBalance).not.toHaveBeenCalled();
    expect(screen.queryByText('Pedir más')).toBeNull();                 // le queda bastante
  });

  it('sin fila en el proyecto muestra 0 y ofrece pedir; pedir avisa y cambia el texto', async () => {
    svc.getMyProjectCredit.mockResolvedValue(null);
    render(<CreditsBadge projectId="p1" />);
    expect(await screen.findByText('0.0 créditos en este proyecto')).toBeTruthy();
    fireEvent.click(screen.getByText('Pedir más'));
    await waitFor(() => expect(svc.requestProjectCredits).toHaveBeenCalledWith('p1'));
    expect(await screen.findByText('Pedido enviado')).toBeTruthy();
  });

  it('si el pedido falla no dice que se envió', async () => {
    svc.getMyProjectCredit.mockResolvedValue({ granted: 100, balance: 50 });
    svc.requestProjectCredits.mockResolvedValue(false);
    render(<CreditsBadge projectId="p1" />);
    fireEvent.click(await screen.findByText('Pedir más'));
    await waitFor(() => expect(svc.requestProjectCredits).toHaveBeenCalled());
    expect(screen.queryByText('Pedido enviado')).toBeNull();
  });

  it('un desarrollador sin proyecto no muestra nada (no cae a la cartera)', async () => {
    const { container } = render(<CreditsBadge projectId={null} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe('');
    expect(wallet.getBalance).not.toHaveBeenCalled();
  });

  it('cualquier otro rol sigue viendo su cartera, igual que antes', async () => {
    auth.role = 'vendedor';
    render(<CreditsBadge projectId="p1" />);
    expect(await screen.findByText('50.0 créditos')).toBeTruthy();
    expect(svc.getMyProjectCredit).not.toHaveBeenCalled();
  });

  it('se refresca cuando el cobro avisa con el evento de créditos', async () => {
    render(<CreditsBadge projectId="p1" />);
    await screen.findByText('12.5 créditos en este proyecto');
    svc.getMyProjectCredit.mockResolvedValue({ granted: 3000, balance: 900 });
    window.dispatchEvent(new CustomEvent('forge:credits-updated'));
    expect(await screen.findByText('9.0 créditos en este proyecto')).toBeTruthy();
  });
});
