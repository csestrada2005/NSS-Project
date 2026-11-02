import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getClientFinanceKPIs: vi.fn(), getCharges: vi.fn(), startChargeCheckout: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), message: vi.fn() }));
const rows = vi.hoisted(() => ({ payments: [] as object[] }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('../../components/brand/LoadingSquares', () => ({ default: () => null }));
vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        auth: { getUser: async () => ({ data: { user: { id: 'c1' } } }) },
        from: (table: string) => (table === 'projects'
          ? { select: () => ({ eq: async () => ({ data: [] }) }) }
          : { select: () => ({ order: () => ({ eq: async () => ({ data: rows.payments }) }) }) }),
      },
    }),
  },
}));

import ClientFinance from './ClientFinance';

const pay = (id: string, status: string, invoice: string) => ({ id, status, invoice_number: invoice, amount: 2500, description: `Concepto ${invoice}`, due_date: null, project_id: null, projects: null, user_id: 'v1' });

beforeEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, '', '/finance');
  rows.payments = [pay('p1', 'pending', 'MEN-202611'), pay('p2', 'pending', 'VIEJO-1'), pay('p3', 'paid', 'MEN-202610'), pay('p4', 'overdue', 'MEN-202609')];
  svc.getClientFinanceKPIs.mockResolvedValue({ totalBilled: 10000, paid: 2500, pending: 7500 });
  svc.getCharges.mockResolvedValue([
    { id: 'c1', payment_id: 'p1', status: 'pending' }, { id: 'c3', payment_id: 'p3', status: 'paid' }, { id: 'c4', payment_id: 'p4', status: 'pending' },
  ]);
});
afterEach(() => { window.history.pushState({}, '', '/'); });

describe('ClientFinance con Stripe', () => {
  it('los cobros del CRM pendientes o vencidos llevan «Pagar»; el pago pagado no lleva nada', async () => {
    render(<ClientFinance />);
    await screen.findByText('MEN-202611');
    expect(screen.getAllByText('Pagar')).toHaveLength(2);                          // p1 (pendiente) y p4 (vencido)
  });

  it('un pago pendiente que NO es del CRM (viejo) conserva «Marcar como Pagado», y los del CRM ya no lo tienen', async () => {
    render(<ClientFinance />);
    await screen.findByText('VIEJO-1');
    expect(screen.getAllByText('Marcar como Pagado')).toHaveLength(1);
  });

  it('si no se pueden leer los cobros no truena: todo se ve como antes, sin botón de pagar', async () => {
    svc.getCharges.mockResolvedValue(null);
    render(<ClientFinance />);
    await screen.findByText('MEN-202611');
    expect(screen.queryByText('Pagar')).toBeNull();
    expect(screen.getAllByText('Marcar como Pagado').length).toBeGreaterThan(0);
  });

  it('al volver de Stripe con ?paid=1 da las gracias y avisa que se está confirmando', async () => {
    window.history.pushState({}, '', '/finance?paid=1');
    render(<ClientFinance />);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('confirmando tu pago')));
  });

  it('al volver con ?canceled=1 dice que se canceló y que puede pagar cuando quiera', async () => {
    window.history.pushState({}, '', '/finance?canceled=1');
    render(<ClientFinance />);
    await waitFor(() => expect(toast.message).toHaveBeenCalledWith(expect.stringContaining('se canceló')));
    expect(toast.success).not.toHaveBeenCalled();
  });
});
