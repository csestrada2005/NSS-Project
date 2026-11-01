import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getMyDeals: vi.fn(), patchDeal: vi.fn(), getDealStageHistory: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ search: '' }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import DealsPage from './DealsPage';

const deal = (o: object) => ({ id: 'd1', user_id: 'v1', title: 'Sitio Luna', value: 1000, stage: 'proposal', monthly_amount: null, deadline: null, contacts: { name: 'Cafe Luna' }, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getDealStageHistory.mockResolvedValue([]);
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

  it('al guardar, cambiar de etapa manda la probabilidad de esa etapa y la mensualidad vacía se guarda como null', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    svc.patchDeal.mockResolvedValue(deal({ stage: 'negotiation' }));
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(screen.getAllByText('Negociación').find((el) => el.tagName === 'BUTTON')!);
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.patchDeal).toHaveBeenCalled());
    expect(svc.patchDeal.mock.calls[0][1]).toMatchObject({ stage: 'negotiation', probability: 70, monthly_amount: null, value: 1000 });
    expect(toast.success).toHaveBeenCalledWith('Deal guardado.');
  });

  it('un precio inválido no llega a la base', async () => {
    svc.getMyDeals.mockResolvedValue([deal({})]);
    render(<DealsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.change(screen.getByDisplayValue('1000'), { target: { value: '-5' } });
    fireEvent.click(screen.getByText('Guardar'));
    expect(svc.patchDeal).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });
});
