import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getMyDeals: vi.fn(), patchDeal: vi.fn(), getDealStageHistory: vi.fn(), getAuditFor: vi.fn(), getProposal: vi.fn(), markDealWon: vi.fn(), deleteDeal: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const nav = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ role: 'vendedor' as string }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('react-router-dom', () => ({ useNavigate: () => nav, useLocation: () => ({ search: '' }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { role: auth.role } }) }));
vi.mock('@/services/AdminService', () => ({ AdminService: { getTeam: async () => [] } }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import DealsPage from './DealsPage';

const deal = (o: object) => ({ id: 'd1', user_id: 'v1', title: 'Sitio Luna', value: 1000, stage: 'proposal', monthly_amount: null, deadline: null, scope_description: null, contacts: { name: 'Cafe Luna' }, ...o });
const proposal = (o: object = {}) => ({ deal_id: 'd1', promo_monthly: 25000, list_monthly: 30000, sent_at: null, sent_to: null, valid_until: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'vendedor';
  svc.getDealStageHistory.mockResolvedValue([]);
  svc.getAuditFor.mockResolvedValue([]);
  svc.getProposal.mockResolvedValue({ ok: true, row: proposal() });
  svc.markDealWon.mockResolvedValue(true);
});

describe('DealsPage', () => {
  it('reparte los deals en las 4 etapas; una etapa vieja (prospecting) cae en Propuesta; suma pipeline y mensualidad de ganados', async () => {
    svc.getMyDeals.mockResolvedValue([
      deal({ id: 'a', title: 'A', stage: 'prospecting', value: 100 }),
      deal({ id: 'b', title: 'B', stage: 'negotiation', value: 200 }),
      deal({ id: 'c', title: 'C', stage: 'closed_won', value: 400, monthly_amount: 50 }),
    ]);
    render(<DealsPage />);
    expect(await screen.findByText('Propuesta · 1')).toBeTruthy();
    expect(screen.getByText('Negociación · 1')).toBeTruthy();
    expect(screen.getByText('Ganado · 1')).toBeTruthy();
    expect(screen.getByText('Perdido · 0')).toBeTruthy();
    expect(screen.getByText('$300')).toBeTruthy();   // pipeline abierto 100 + 200
  });

  it('el vendedor ya NO edita nombre ni precio a mano: ve el resumen y «Abrir propuesta» lo lleva a la propuesta; sin «Edición manual»', async () => {
    svc.getMyDeals.mockResolvedValue([deal({ scope_description: 'Plan NEBU, contrato de 3 meses.' })]);
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    expect(await screen.findByText(/La propuesta aún no se ha enviado/)).toBeTruthy();
    expect(screen.getByText('Plan NEBU, contrato de 3 meses.')).toBeTruthy();
    expect(screen.queryByText('Edición manual (admin)')).toBeNull();
    expect(screen.queryByText('Guardar')).toBeNull();
    fireEvent.click(screen.getByText('Abrir propuesta'));
    expect(nav).toHaveBeenCalledWith('/deals/d1/proposal');
  });

  it('Ganado dentro de la vigencia: ofrece promo por defecto; 3 pagos = $75,000; de contado = $60,000; manda la forma de pago y el total', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.getProposal.mockResolvedValue({ ok: true, row: proposal({ sent_at: '2026-11-03T10:00:00Z', valid_until: '2999-01-01' }) });
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Marcar ganado'));
    expect(screen.getByText(/Valor del contrato:/).textContent).toContain('$75,000');
    expect(screen.getByText(/se renegocia/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/De contado/));
    expect(screen.getByText(/Valor del contrato:/).textContent).toContain('$60,000');
    fireEvent.click(screen.getByText('Confirmar: ganado'));
    await waitFor(() => expect(svc.markDealWon).toHaveBeenCalledWith('d1', { scheme: 'contado', price: 'promo', total: 60000 }));
  });

  it('Ganado con la vigencia vencida: el precio de lista por defecto ($90,000 en 3 pagos) y se puede volver a la promo', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.getProposal.mockResolvedValue({ ok: true, row: proposal({ sent_at: '2026-10-01T10:00:00Z', valid_until: '2026-10-08' }) });
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Marcar ganado'));
    expect(screen.getByText(/Valor del contrato:/).textContent).toContain('$90,000');
    fireEvent.click(screen.getByText('Promo'));
    expect(screen.getByText(/Valor del contrato:/).textContent).toContain('$75,000');
  });

  it('Ganado sin propuesta: pide armarla primero y no marca nada', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.getProposal.mockResolvedValue({ ok: true, row: null });
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Marcar ganado'));
    expect(screen.getByText(/primero arma la propuesta/)).toBeTruthy();
    expect(screen.queryByText('Confirmar: ganado')).toBeNull();
    expect(svc.markDealWon).not.toHaveBeenCalled();
  });

  it('si no se puede guardar el ganado, avisa y no cierra el panel', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.markDealWon.mockResolvedValue(false);
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Marcar ganado'));
    fireEvent.click(screen.getByText('Confirmar: ganado'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo guardar. Intenta de nuevo.'));
    expect(screen.getByText('Confirmar: ganado')).toBeTruthy();
  });

  it('Perdido: pide el motivo y manda etapa perdido con probabilidad 0', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.patchDeal.mockResolvedValue(deal({ stage: 'closed_lost' }));
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Marcar perdido'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Muy caro' } });
    fireEvent.click(screen.getByText('Confirmar: perdido'));
    await waitFor(() => expect(svc.patchDeal).toHaveBeenCalledWith('d1', { stage: 'closed_lost', probability: 0, lost_reason: 'Muy caro' }));
  });

  it('un deal ya ganado no ofrece Ganado/Perdido', async () => {
    svc.getMyDeals.mockResolvedValue([deal({ stage: 'closed_won', value: 75000 })]);
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    await screen.findByText('Abrir propuesta');
    expect(screen.queryByText('Marcar ganado')).toBeNull();
    expect(screen.queryByText('Marcar perdido')).toBeNull();
  });

  it('admin, edición manual: cambiar de etapa manda la probabilidad de esa etapa y la mensualidad vacía se guarda como null', async () => {
    auth.role = 'admin';
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.patchDeal.mockResolvedValue(deal({ stage: 'negotiation' }));
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Edición manual (admin)'));
    fireEvent.click(screen.getAllByText('Negociación').find((el) => el.tagName === 'BUTTON')!);
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.patchDeal).toHaveBeenCalled());
    expect(svc.patchDeal.mock.calls[0][1]).toMatchObject({ stage: 'negotiation', probability: 70, monthly_amount: null, value: 1000 });
    expect(toast.success).toHaveBeenCalledWith('Deal guardado.');
  });

  it('admin, edición manual: un precio inválido no llega a la base', async () => {
    auth.role = 'admin';
    svc.getMyDeals.mockResolvedValue([deal({})]);
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Edición manual (admin)'));
    fireEvent.change(screen.getByDisplayValue('1000'), { target: { value: '-5' } });
    fireEvent.click(screen.getByText('Guardar'));
    expect(svc.patchDeal).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });
});

describe('DealsPage: corregir un deal', () => {
  it('el vendedor edita nombre y deadline de su deal abierto; el precio no se toca', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.patchDeal.mockResolvedValue(deal({ title: 'Sitio Luna 2' }));
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Editar datos'));
    fireEvent.change(screen.getByDisplayValue('Sitio Luna'), { target: { value: 'Sitio Luna 2' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.patchDeal).toHaveBeenCalledWith('d1', { title: 'Sitio Luna 2', deadline: null, scope_description: null }));
  });

  it('«Borrar deal» sólo en Propuesta, con confirmación; en Negociación no aparece', async () => {
    svc.getMyDeals.mockResolvedValue([deal({}), deal({ id: 'd2', title: 'Taller', stage: 'negotiation' })]);
    svc.deleteDeal.mockResolvedValue(true);
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Taller'));
    await screen.findByText('Abrir propuesta');
    expect(screen.queryByText('Borrar deal')).toBeNull();
    fireEvent.click(screen.getByLabelText('close'));
    fireEvent.click(await screen.findByText('Sitio Luna'));
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(await screen.findByText('Borrar deal'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(svc.deleteDeal).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByText('Borrar deal'));
    await waitFor(() => expect(svc.deleteDeal).toHaveBeenCalledWith('d1'));
    await waitFor(() => expect(screen.queryByText('Abrir propuesta')).toBeNull());   // la ventana se cierra
  });
});
