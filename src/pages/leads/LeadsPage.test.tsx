import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getPoolLeads: vi.fn(), getOwnedLeads: vi.fn(), claimLead: vi.fn(), releaseLead: vi.fn(), createLead: vi.fn(), updateLeadStatus: vi.fn(),
  getDealIdsByContact: vi.fn(), createDealFromLead: vi.fn(),
}));
const nav = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'v1' }, profile: { role: 'vendedor' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import LeadsPage from './LeadsPage';

const lead = { id: 'l1', user_id: 'a', name: 'Cafe Luna', company: 'Luna SA', project_summary: 'Sitio con reservas', created_at: '2026-11-02T00:00:00Z', in_pool: true };

beforeEach(() => {
  vi.clearAllMocks();
  svc.getPoolLeads.mockResolvedValue({ ok: true, data: [lead] });
  svc.getOwnedLeads.mockResolvedValue({ ok: true, data: [] });
  svc.getDealIdsByContact.mockResolvedValue({});
});

describe('LeadsPage (vendedor)', () => {
  it('muestra el lead libre del Pool y al tomarlo avisa y pasa a Mis leads', async () => {
    svc.claimLead.mockResolvedValue({ ok: true, data: { ...lead, in_pool: false, owner_id: 'v1' } });
    render(<LeadsPage />);
    expect(await screen.findByText('Cafe Luna')).toBeTruthy();
    fireEvent.click(screen.getByText('Tomar'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Ahora el lead es tuyo.'));
    expect(svc.claimLead).toHaveBeenCalledWith('l1');
    expect(screen.getByText('Aún no tienes leads. Toma uno del Pool.')).toBeTruthy();
  });

  it('si otro vendedor se adelantó: aviso claro (sin error técnico) y se vuelve a cargar la lista', async () => {
    svc.claimLead.mockResolvedValue({ ok: false, reason: 'taken' });
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText('Tomar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Otro vendedor ya tomó este lead.'));
    expect(svc.getPoolLeads.mock.calls.length).toBeGreaterThan(1);
  });

  it('sin la migración aplicada: dice qué falta en vez de romperse', async () => {
    svc.getPoolLeads.mockResolvedValue({ ok: false, reason: 'missing_migration' });
    render(<LeadsPage />);
    expect(await screen.findByText(/Falta aplicar la actualización de la base del CRM/)).toBeTruthy();
  });
});

describe('LeadsPage: de lead a deal', () => {
  const mineLead = (status: string) => ({ ...lead, in_pool: false, owner_id: 'v1', status });

  it('«Crear deal» sólo aparece con el lead en Interesado; crea el deal y abre su ficha', async () => {
    svc.getOwnedLeads.mockResolvedValue({ ok: true, data: [mineLead('contacted'), { ...mineLead('interested'), id: 'l2', name: 'Taller Z' }] });
    svc.createDealFromLead.mockResolvedValue({ id: 'd1' });
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText(/Mis leads/));
    expect(await screen.findByText('Taller Z')).toBeTruthy();
    expect(screen.getAllByText('Crear deal')).toHaveLength(1);
    fireEvent.click(screen.getByText('Crear deal'));
    await waitFor(() => expect(nav).toHaveBeenCalledWith('/deals/d1/proposal'));
    expect(svc.createDealFromLead).toHaveBeenCalledWith(expect.objectContaining({ id: 'l2' }));
  });

  it('si el lead ya tiene deal, el botón dice «Ver deal» y no crea otro', async () => {
    svc.getOwnedLeads.mockResolvedValue({ ok: true, data: [mineLead('interested')] });
    svc.getDealIdsByContact.mockResolvedValue({ l1: 'd9' });
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText(/Mis leads/));
    fireEvent.click(await screen.findByText('Ver deal'));
    expect(nav).toHaveBeenCalledWith('/deals?open=d9');
    expect(svc.createDealFromLead).not.toHaveBeenCalled();
  });
});
