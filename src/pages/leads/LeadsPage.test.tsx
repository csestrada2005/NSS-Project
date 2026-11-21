import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getPoolLeadsPage: vi.fn(), getOwnedLeadsPage: vi.fn(), LEADS_PAGE_SIZE: 25, claimLead: vi.fn(), releaseLead: vi.fn(), createLead: vi.fn(), updateLeadStatus: vi.fn(),
  getDealIdsByContact: vi.fn(), createDealFromLead: vi.fn(), updateLead: vi.fn(), deleteLead: vi.fn(),
}));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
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
  svc.getPoolLeadsPage.mockResolvedValue({ ok: true, data: { rows: [lead], total: 1 } });
  svc.getOwnedLeadsPage.mockResolvedValue({ ok: true, data: { rows: [], total: 1 } });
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
    expect(svc.getPoolLeadsPage.mock.calls.length).toBeGreaterThan(1);
  });

  it('sin la migración aplicada: dice qué falta en vez de romperse', async () => {
    svc.getPoolLeadsPage.mockResolvedValue({ ok: false, reason: 'missing_migration' });
    render(<LeadsPage />);
    expect(await screen.findByText(/Falta aplicar la actualización de la base del CRM/)).toBeTruthy();
  });
});

describe('LeadsPage: páginas y búsqueda en el servidor', () => {
  it('muestra el total real, pasa de página y la búsqueda pide al servidor (con espera) desde la página 1', async () => {
    svc.getPoolLeadsPage.mockResolvedValue({ ok: true, data: { rows: [lead], total: 60 } });
    render(<LeadsPage />);
    expect(await screen.findByText('Pool (60)')).toBeTruthy();
    expect(screen.getByText('Página 1 de 3')).toBeTruthy();
    fireEvent.click(screen.getByText('Siguiente'));
    await waitFor(() => expect(svc.getPoolLeadsPage).toHaveBeenCalledWith({ page: 2, search: '' }));
    fireEvent.change(screen.getByLabelText(/Buscar por nombre/), { target: { value: '555' } });
    await waitFor(() => expect(svc.getPoolLeadsPage).toHaveBeenCalledWith({ page: 1, search: '555' }));
  });
});

describe('LeadsPage: de lead a deal', () => {
  const mineLead = (status: string) => ({ ...lead, in_pool: false, owner_id: 'v1', status });

  it('«Crear deal» sólo aparece con el lead en Interesado; crea el deal y abre su ficha', async () => {
    svc.getOwnedLeadsPage.mockResolvedValue({ ok: true, data: { rows: [mineLead('contacted'), { ...mineLead('interested'), id: 'l2', name: 'Taller Z' }], total: 1 } });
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
    svc.getOwnedLeadsPage.mockResolvedValue({ ok: true, data: { rows: [mineLead('interested')], total: 1 } });
    svc.getDealIdsByContact.mockResolvedValue({ l1: 'd9' });
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText(/Mis leads/));
    fireEvent.click(await screen.findByText('Ver deal'));
    expect(nav).toHaveBeenCalledWith('/deals?open=d9');
    expect(svc.createDealFromLead).not.toHaveBeenCalled();
  });
});

describe('LeadsPage: corregir un lead', () => {
  const mine = { ...lead, in_pool: false, owner_id: 'v1', status: 'new', email: 'mal@x.com' };

  it('Editar abre el formulario con los datos, guarda lo corregido y recarga', async () => {
    svc.getOwnedLeadsPage.mockResolvedValue({ ok: true, data: { rows: [mine], total: 1 } });
    svc.updateLead.mockResolvedValue({ ok: true, data: mine });
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText(/Mis leads/));
    fireEvent.click(await screen.findByText('Editar'));
    const email = (await screen.findByDisplayValue('mal@x.com')) as HTMLInputElement;
    fireEvent.change(email, { target: { value: 'bien@x.com' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.updateLead).toHaveBeenCalledWith('l1', expect.objectContaining({ name: 'Cafe Luna', email: 'bien@x.com' })));
    expect(toast.success).toHaveBeenCalledWith('Lead actualizado.');
  });

  it('el nombre sigue siendo obligatorio al editar', async () => {
    svc.getOwnedLeadsPage.mockResolvedValue({ ok: true, data: { rows: [mine], total: 1 } });
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText(/Mis leads/));
    fireEvent.click(await screen.findByText('Editar'));
    fireEvent.change(await screen.findByDisplayValue('Cafe Luna'), { target: { value: '  ' } });
    fireEvent.click(screen.getByText('Guardar'));
    expect(await screen.findByText('El nombre es obligatorio')).toBeTruthy();
    expect(svc.updateLead).not.toHaveBeenCalled();
  });

  it('Borrar pide confirmación; si dices que no, no borra; si dices que sí, borra', async () => {
    svc.getOwnedLeadsPage.mockResolvedValue({ ok: true, data: { rows: [mine], total: 1 } });
    svc.deleteLead.mockResolvedValue('ok');
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText(/Mis leads/));
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(await screen.findByText('Borrar'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(svc.deleteLead).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByText('Borrar'));
    await waitFor(() => expect(svc.deleteLead).toHaveBeenCalledWith('l1'));
    expect(toast.success).toHaveBeenCalledWith('Lead borrado.');
  });

  it('un lead que ya tiene deal NO se borra: avisa y ni siquiera pregunta', async () => {
    svc.getOwnedLeadsPage.mockResolvedValue({ ok: true, data: { rows: [mine], total: 1 } });
    svc.getDealIdsByContact.mockResolvedValue({ l1: 'd9' });
    render(<LeadsPage />);
    fireEvent.click(await screen.findByText(/Mis leads/));
    fireEvent.click(await screen.findByText('Borrar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Este lead ya tiene un deal, así que no se puede borrar.'));
    expect(confirm).not.toHaveBeenCalled();
    expect(svc.deleteLead).not.toHaveBeenCalled();
  });

  it('el vendedor no ve Editar/Borrar en los leads libres del Pool (sólo el admin)', async () => {
    render(<LeadsPage />);
    await screen.findByText('Cafe Luna');
    expect(screen.queryByText('Editar')).toBeNull();
  });
});
