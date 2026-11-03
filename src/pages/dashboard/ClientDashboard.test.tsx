import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getMyGroups: vi.fn(), getPlan: vi.fn(), getCharges: vi.fn(), getProjectUpdates: vi.fn(), ensurePlanCharges: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));

import ClientDashboard from './ClientDashboard';

const group = { id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'v1', created_at: '2026-11-02T09:00:00Z' };
const plan = { access: 'client', start_date: '2026-11-01', month: 1, hours_month: 0, hours_bag: 8, forge_project_id: null, entries: [],
  items: [{ component: 'web', included: true, status: 'pendiente', detail: null, state: 'por_iniciar' }, { component: 'anuncios', included: false, status: 'pendiente', detail: null, state: 'pendiente' }] };
const charge = (o: object) => ({ id: 'c1', payment_id: 'p1', group_id: 'g1', kind: 'unico', period: null, concept: 'Anticipo 50%', amount: 500, status: 'pending', due_date: '2026-11-10', paid_at: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.ensurePlanCharges.mockResolvedValue(0);
  svc.getMyGroups.mockResolvedValue([group]);
  svc.getPlan.mockResolvedValue(plan);
  svc.getCharges.mockResolvedValue([charge({}), charge({ id: 'c2', status: 'paid', amount: 300, concept: 'Dominio' })]);
  svc.getProjectUpdates.mockResolvedValue([{ id: 'u1', group_id: 'g1', author_id: 'dev', body: 'Portada lista', created_at: '2026-11-02T10:00:00Z' }]);
});

describe('ClientDashboard (Resumen del cliente)', () => {
  it('muestra el proyecto de «Mi proyecto», solo las piezas compradas, lo que debe y el último avance', async () => {
    render(<ClientDashboard />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(await screen.findByText('Página web')).toBeTruthy();
    expect(screen.queryByText('Anuncios')).toBeNull();            // no se compró
    expect(await screen.findByText('Anticipo 50%')).toBeTruthy();
    expect(screen.getAllByText('$500').length).toBeGreaterThan(0);  // por pagar
    expect(await screen.findByText('Portada lista')).toBeTruthy();
  });

  it('sin proyectos dice lo mismo que «Mi proyecto»', async () => {
    svc.getMyGroups.mockResolvedValue([]);
    render(<ClientDashboard />);
    expect(await screen.findByText(/Aún no tienes proyectos/)).toBeTruthy();
    expect(screen.queryByText(/Sin proyectos asignados/)).toBeNull();
  });

  it('al corriente: sin cobros pendientes lo dice', async () => {
    svc.getCharges.mockResolvedValue([charge({ status: 'paid' })]);
    render(<ClientDashboard />);
    expect(await screen.findByText(/Estás al corriente/)).toBeTruthy();
  });
});
