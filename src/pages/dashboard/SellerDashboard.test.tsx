import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getSellerRaw: vi.fn() }));
const nav = vi.hoisted(() => vi.fn());
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'v1' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import SellerDashboard from './SellerDashboard';

const empty = { leads: [], deals: [], paidThisMonth: 0, tasks: [], target: null };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

beforeEach(() => vi.clearAllMocks());

describe('SellerDashboard', () => {
  it('sin datos: ceros, «Sin meta todavía» y mensaje de nada urgente (sin romperse)', async () => {
    svc.getSellerRaw.mockResolvedValue(empty);
    render(<SellerDashboard />);
    expect(await screen.findByText('Sin meta todavía')).toBeTruthy();
    expect(screen.getByText(/Nada urgente/)).toBeTruthy();
    expect(screen.getByText('Aún no hay deals ganados con mensualidad.')).toBeTruthy();
  });

  it('un deal con deadline mañana aparece en «Para hoy» y al tocarlo abre su ficha', async () => {
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    svc.getSellerRaw.mockResolvedValue({ ...empty, deals: [{ id: 'd1', title: 'Sitio Luna', value: 1000, stage: 'negotiation', monthly_amount: null, deadline: ymd(tomorrow), closed_at: null }] });
    render(<SellerDashboard />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    expect(screen.getByText('Deadline en 1 d')).toBeTruthy();
    expect(nav).toHaveBeenCalledWith('/deals?open=d1');
  });

  it('con meta y un cierre este mes la barra avanza', async () => {
    svc.getSellerRaw.mockResolvedValue({ ...empty, target: 20000, deals: [{ id: 'd', title: 'X', value: 5000, stage: 'closed_won', monthly_amount: null, deadline: null, closed_at: new Date().toISOString() }] });
    render(<SellerDashboard />);
    const bar = await screen.findByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
  });
});
