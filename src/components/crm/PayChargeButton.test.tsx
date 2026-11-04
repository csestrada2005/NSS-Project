import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ startChargeCheckout: vi.fn(), getBankInfo: vi.fn(), uploadTransferProof: vi.fn(), PROOF_TYPES: ['application/pdf', 'image/png'], PROOF_MAX_BYTES: 10 * 1024 * 1024 }));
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

describe('PayChargeButton con transferencia', () => {
  const charge = { id: 'ch1', group_id: 'g1', amount: 500, concept: 'Anticipo 50%' };
  const bank = { bank: 'Banco X', holder: 'Titular Y', account: '123', card: '', clabe: '999888777', concept_hint: 'Sitio Luna' };

  it('pregunta «¿En línea o transferencia?»; la transferencia muestra los datos bancarios y sube el comprobante', async () => {
    svc.getBankInfo.mockResolvedValue(bank);
    svc.uploadTransferProof.mockResolvedValue(true);
    const onChanged = vi.fn();
    render(<PayChargeButton paymentId="p1" lang="es" charge={charge} onChanged={onChanged} />);
    fireEvent.click(screen.getByText('Pagar'));
    expect(screen.getByText('¿Cómo quieres pagar?')).toBeTruthy();
    expect(svc.startChargeCheckout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Transferencia'));
    expect(await screen.findByText('Titular Y')).toBeTruthy();
    expect(screen.getByText('999888777')).toBeTruthy();
    const file = new File(['x'], 'comprobante.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Adjuntar comprobante'), { target: { files: [file] } });
    await waitFor(() => expect(svc.uploadTransferProof).toHaveBeenCalledWith('ch1', 'g1', file));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalled();
  });

  it('«Requiero factura»: sin datos fiscales válidos no sube; con ellos manda el RFC en mayúsculas', async () => {
    svc.getBankInfo.mockResolvedValue(bank);
    svc.uploadTransferProof.mockResolvedValue(true);
    render(<PayChargeButton paymentId="p1" lang="es" charge={charge} />);
    fireEvent.click(screen.getByText('Pagar'));
    fireEvent.click(screen.getByText('Transferencia'));
    await screen.findByText('Titular Y');
    fireEvent.click(screen.getByLabelText('Requiero factura'));
    const file = new File(['x'], 'c.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Adjuntar comprobante'), { target: { files: [file] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(svc.uploadTransferProof).not.toHaveBeenCalled();
    for (const [l, v] of [['RFC', 'xaxx010101000'], ['Razón social', 'Luna SA'], ['Código postal fiscal', '06600'], ['Régimen fiscal (ej. 601)', '601'], ['Uso de CFDI (ej. G03)', 'G03'], ['Correo para la factura', 'f@luna.com']]) fireEvent.change(screen.getByLabelText(l), { target: { value: v } });
    fireEvent.change(screen.getByLabelText('Adjuntar comprobante'), { target: { files: [file] } });
    await waitFor(() => expect(svc.uploadTransferProof).toHaveBeenCalledWith('ch1', 'g1', file, expect.objectContaining({ rfc: 'XAXX010101000', cp: '06600' })));
  });

  it('un archivo que no es PDF o imagen se rechaza sin subir', async () => {
    svc.getBankInfo.mockResolvedValue(bank);
    render(<PayChargeButton paymentId="p1" lang="es" charge={charge} />);
    fireEvent.click(screen.getByText('Pagar'));
    fireEvent.click(screen.getByText('Transferencia'));
    await screen.findByText('Titular Y');
    fireEvent.change(screen.getByLabelText('Adjuntar comprobante'), { target: { files: [new File(['x'], 'virus.exe', { type: 'application/x-msdownload' })] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(svc.uploadTransferProof).not.toHaveBeenCalled();
  });

  it('«En línea» manda a la tarjeta', async () => {
    svc.startChargeCheckout.mockResolvedValue({ ok: true, url: 'https://checkout.stripe.com/x' });
    render(<PayChargeButton paymentId="p1" lang="es" charge={charge} />);
    fireEvent.click(screen.getByText('Pagar'));
    fireEvent.click(screen.getByText('En línea (tarjeta)'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/x'));
  });
});
