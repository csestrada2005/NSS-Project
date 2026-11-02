import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ startChargeCheckout: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));

import { PayChargeButton } from './PayChargeButton';

const assign = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign } });
});

describe('PayChargeButton', () => {
  it('pide la sesión de pago de ESE cobro y manda al cliente a la página de Stripe', async () => {
    svc.startChargeCheckout.mockResolvedValue({ ok: true, url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    render(<PayChargeButton paymentId="p1" lang="es" />);
    fireEvent.click(screen.getByText('Pagar'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1'));
    expect(svc.startChargeCheckout).toHaveBeenCalledWith('p1');
  });

  it('un doble clic no abre dos pagos', async () => {
    svc.startChargeCheckout.mockResolvedValue({ ok: true, url: 'https://x' });
    render(<PayChargeButton paymentId="p1" lang="es" />);
    fireEvent.click(screen.getByText('Pagar'));
    fireEvent.click(screen.getByText('Abriendo…'));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(svc.startChargeCheckout).toHaveBeenCalledTimes(1);
  });

  it('sin llaves explica que los pagos no están configurados y deja volver a intentar', async () => {
    svc.startChargeCheckout.mockResolvedValue({ ok: false, error: 'NOT_CONFIGURED', message: 'x' });
    render(<PayChargeButton paymentId="p1" lang="es" />);
    fireEvent.click(screen.getByText('Pagar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('todavía no están configurados')));
    expect((screen.getByText('Pagar') as HTMLButtonElement).disabled).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('otros errores del servidor se muestran tal cual; los de red/Stripe, con un mensaje genérico', async () => {
    svc.startChargeCheckout.mockResolvedValueOnce({ ok: false, error: 'ALREADY_PAID', message: 'Este cobro ya está pagado.' });
    render(<PayChargeButton paymentId="p1" lang="es" />);
    fireEvent.click(screen.getByText('Pagar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Este cobro ya está pagado.'));
    svc.startChargeCheckout.mockResolvedValueOnce({ ok: false, error: 'STRIPE_ERROR', message: 'detalle técnico' });
    fireEvent.click(screen.getByText('Pagar'));
    await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith(expect.stringContaining('Intenta de nuevo')));
  });
});
