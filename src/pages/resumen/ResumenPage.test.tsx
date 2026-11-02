import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { LanguageProvider } from '@/contexts/LanguageContext';

const auth = vi.hoisted(() => ({ role: 'admin' as string | null }));
const svc = vi.hoisted(() => ({
  getPoolLeads: vi.fn(), getOwnedLeads: vi.fn(), getMyDeals: vi.fn(), getProjects: vi.fn(), getPayments: vi.fn(), getTasks: vi.fn(),
  getFinanceOverview: vi.fn(), getCreditsOverview: vi.fn(), getOfficeNow: vi.fn(), getAnalystReports: vi.fn(), getRecentProjects: vi.fn(),
  getMyGroups: vi.fn(), getContentItems: vi.fn(), getSellerRaw: vi.fn(),
}));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/services/AdminService', () => ({ AdminService: { getPendingUsers: vi.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, profile: { role: auth.role }, loading: false, isCliente: false }) }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({ unreadCount: 4 }) }));

import ResumenPage from './ResumenPage';
import { cardsFor } from './cards';

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const setup = () => render(
  <LanguageProvider><MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<ResumenPage />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter></LanguageProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'admin';
  svc.getPoolLeads.mockResolvedValue({ ok: true, data: [1, 2, 3] });
  svc.getOwnedLeads.mockResolvedValue({ ok: true, data: [1] });
  svc.getMyDeals.mockResolvedValue([{ stage: 'proposal' }, { stage: 'closed_won' }, { stage: 'closed_lost' }]);
  svc.getProjects.mockResolvedValue({ data: [], count: 7 });
  svc.getPayments.mockResolvedValue({ data: [{ status: 'pending' }, { status: 'overdue' }, { status: 'overdue' }], count: 3 });
  svc.getTasks.mockResolvedValue([{ status: 'pendiente', due_date: '2000-01-01' }, { status: 'hecha', due_date: null }]);
  svc.getFinanceOverview.mockResolvedValue({ pending_total: 1000, overdue_total: 250, mrr: 3000 });
  svc.getCreditsOverview.mockResolvedValue({ rows: [1, 2], requests: [1], developers: [], projects: [] });
  svc.getOfficeNow.mockResolvedValue([1, 2]);
  svc.getAnalystReports.mockResolvedValue([{ created_at: '2026-11-01T10:00:00Z', findings: [1, 2, 3] }]);
  svc.getRecentProjects.mockResolvedValue([1, 2, 3, 4]);
  svc.getMyGroups.mockResolvedValue([{ kind: 'project' }, { kind: 'chat' }]);
  svc.getContentItems.mockResolvedValue([1]);
});

describe('cardsFor (quién ve qué)', () => {
  const ids = (r: string) => cardsFor(r).map((c) => c.id);
  it('admin ve todas las áreas de gestión', () => {
    expect(ids('admin')).toEqual(expect.arrayContaining(['leads', 'pipeline', 'projects', 'payments', 'finanzas', 'credits', 'approvals', 'analyst', 'forge', 'tasks', 'office', 'notifications']));
    expect(ids('admin')).not.toContain('mimes');
  });
  it('dev: sus proyectos y Forge; nada de dinero ni leads', () => {
    expect(ids('dev')).toEqual(['forge', 'myprojects', 'tasks', 'office', 'notifications']);
  });
  it('vendedor: Mi mes, leads, pipeline, proyectos y pagos; sin finanzas ni aprobaciones', () => {
    expect(ids('vendedor')).toEqual(['mimes', 'leads', 'pipeline', 'projects', 'payments', 'tasks', 'office', 'notifications']);
  });
  it('marketing, diseñadora y finanzas: sólo lo suyo', () => {
    expect(ids('marketing')).toEqual(['leads', 'content', 'tasks', 'office', 'notifications']);
    expect(ids('disenadora')).toEqual(['content', 'tasks', 'office', 'notifications']);
    expect(ids('finanzas')).toEqual(['finanzas', 'tasks', 'office', 'notifications']);
  });
  it('sin rol no ve nada', () => { expect(cardsFor(null)).toEqual([]); });
});

describe('ResumenPage', () => {
  it('muestra las cifras de cada tarjeta del admin', async () => {
    setup();
    expect(screen.getByText('Resumen')).toBeTruthy();
    const leads = screen.getByLabelText('Leads');
    await waitFor(() => expect(within(leads).getByText('3')).toBeTruthy());           // en el Pool
    const fin = screen.getByLabelText('Finanzas');
    await waitFor(() => expect(within(fin).getByText('$1,000')).toBeTruthy());
    expect(within(fin).getByText('$3,000')).toBeTruthy();
    const ap = screen.getByLabelText('Aprobaciones');
    await waitFor(() => expect(within(ap).getByText('2')).toBeTruthy());
    expect(within(screen.getByLabelText('Notificaciones')).getByText('4')).toBeTruthy();
    expect(within(screen.getByLabelText('Tareas')).getAllByText('1').length).toBe(2);  // 1 pendiente, 1 vencida
  });

  it('«Ver todo» lleva a la pantalla completa', async () => {
    setup();
    fireEvent.click(within(screen.getByLabelText('Pagos')).getByText('Ver todo'));
    expect((await screen.findByTestId('where')).textContent).toBe('/finance');
  });

  it('si una tarjeta falla, sólo esa avisa y las demás siguen', async () => {
    svc.getCreditsOverview.mockResolvedValue(null);
    setup();
    await waitFor(() => expect(within(screen.getByLabelText('Créditos')).getByText('No se pudo cargar esta tarjeta.')).toBeTruthy());
    await waitFor(() => expect(within(screen.getByLabelText('Leads')).getByText('3')).toBeTruthy());
  });

  it('el dev sólo ve sus tarjetas (no pide datos de dinero)', async () => {
    auth.role = 'dev';
    setup();
    await waitFor(() => expect(within(screen.getByLabelText('Mis proyectos')).getByText('1')).toBeTruthy());
    expect(screen.queryByLabelText('Finanzas')).toBeNull();
    expect(svc.getFinanceOverview).not.toHaveBeenCalled();
    expect(svc.getPayments).not.toHaveBeenCalled();
  });
});

describe('memoria de datos y botón Actualizar', () => {
  it('al volver al Resumen se ve lo de la vez pasada al instante, sin puntitos, y se actualiza por detrás', async () => {
    const first = setup();
    await waitFor(() => expect(within(screen.getByLabelText('Leads')).getByText('3')).toBeTruthy());
    first.unmount();
    // la carga siguiente tarda: lo guardado ya está a la vista
    svc.getPoolLeads.mockReturnValue(new Promise(() => {}));
    setup();
    expect(within(screen.getByLabelText('Leads')).getByText('3')).toBeTruthy();
    expect(within(screen.getByLabelText('Leads')).queryByRole('status')).toBeNull();
  });

  it('si la actualización falla, se queda lo que ya se veía', async () => {
    const first = setup();
    await waitFor(() => expect(within(screen.getByLabelText('Créditos')).getByText('2')).toBeTruthy());
    first.unmount();
    svc.getCreditsOverview.mockResolvedValue(null);
    setup();
    await new Promise((r) => setTimeout(r, 20));
    expect(within(screen.getByLabelText('Créditos')).getByText('2')).toBeTruthy();
    expect(within(screen.getByLabelText('Créditos')).queryByText('No se pudo cargar esta tarjeta.')).toBeNull();
  });
});
