import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getCreditsOverview: vi.fn(), grantProjectCredits: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import CreditsPage from './CreditsPage';

const overview = (o: object = {}) => ({
  rows: [{ project_id: 'pa', project_name: 'proyecto-a', developer_id: 'd1', developer_name: 'Dani', granted: 3000, balance: 1250, used: 1750 }],
  requests: [{ id: 'r1', project_id: 'pb', project_name: 'proyecto-b', developer_id: 'd2', developer_name: 'Dora', note: 'Me falta para el login', created_at: '2026-11-02T10:00:00Z' }],
  developers: [{ id: 'd1', name: 'Dani' }, { id: 'd2', name: 'Dora' }],
  projects: [{ id: 'pa', name: 'proyecto-a' }, { id: 'pb', name: 'proyecto-b' }], ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getCreditsOverview.mockResolvedValue(overview());
  svc.grantProjectCredits.mockResolvedValue(true);
});

describe('CreditsPage', () => {
  it('muestra otorgado, usado y disponible en créditos (unidades / 100) y la petición pendiente con su nota', async () => {
    render(<CreditsPage />);
    expect(await screen.findByText(/Otorgado 30\.0/)).toBeTruthy();
    expect(screen.getByText(/Usado 17\.5/)).toBeTruthy();
    expect(screen.getByText(/Disponible 12\.5/)).toBeTruthy();
    expect(screen.getByText('Me falta para el login')).toBeTruthy();
  });

  it('atender una petición otorga el monto en unidades internas y la recarga', async () => {
    render(<CreditsPage />);
    fireEvent.change(await screen.findByLabelText('Créditos proyecto-b Dora'), { target: { value: '10' } });
    fireEvent.click(screen.getAllByText('Otorgar')[0]);
    await waitFor(() => expect(svc.grantProjectCredits).toHaveBeenCalledWith('pb', 'd2', 1000));
    await waitFor(() => expect(svc.getCreditsOverview).toHaveBeenCalledTimes(2));
  });

  it('agregar y quitar en una fila mandan el signo correcto; un monto inválido no se manda', async () => {
    render(<CreditsPage />);
    const box = await screen.findByLabelText('Créditos proyecto-a Dani');
    fireEvent.change(box, { target: { value: 'abc' } });
    fireEvent.click(screen.getByText('Agregar'));
    expect(svc.grantProjectCredits).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); // el botón sigue «ocupado» hasta que termina la acción anterior
    fireEvent.change(box, { target: { value: '2.5' } });
    fireEvent.click(screen.getByText('Quitar'));
    await waitFor(() => expect(svc.grantProjectCredits).toHaveBeenCalledWith('pa', 'd1', -250));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); // el botón sigue «ocupado» hasta que termina la acción anterior
    fireEvent.change(box, { target: { value: '1' } });
    fireEvent.click(screen.getByText('Agregar'));
    await waitFor(() => expect(svc.grantProjectCredits).toHaveBeenLastCalledWith('pa', 'd1', 100));
  });

  it('«Quitar» está apagado cuando ya no queda saldo', async () => {
    svc.getCreditsOverview.mockResolvedValue(overview({ rows: [{ project_id: 'pa', project_name: 'proyecto-a', developer_id: 'd1', developer_name: 'Dani', granted: 500, balance: 0, used: 500 }] }));
    render(<CreditsPage />);
    fireEvent.change(await screen.findByLabelText('Créditos proyecto-a Dani'), { target: { value: '1' } });
    expect((screen.getByText('Quitar') as HTMLButtonElement).disabled).toBe(true);
  });

  it('dar créditos nuevos: exige proyecto, desarrollador y monto; manda los tres', async () => {
    render(<CreditsPage />);
    const give = (await screen.findAllByText('Otorgar')).pop() as HTMLButtonElement;
    expect(give.disabled).toBe(true);
    pick(screen.getByLabelText('Proyecto'), 'pa');
    pick(screen.getByLabelText('Desarrollador'), 'd2');
    fireEvent.change(screen.getAllByLabelText('Créditos')[0], { target: { value: '5' } });
    fireEvent.click(give);
    await waitFor(() => expect(svc.grantProjectCredits).toHaveBeenCalledWith('pa', 'd2', 500));
  });

  it('si la base falla avisa y no recarga; si no carga muestra el aviso', async () => {
    svc.grantProjectCredits.mockResolvedValue(false);
    const { unmount } = render(<CreditsPage />);
    fireEvent.change(await screen.findByLabelText('Créditos proyecto-a Dani'), { target: { value: '1' } });
    fireEvent.click(screen.getByText('Agregar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(svc.getCreditsOverview).toHaveBeenCalledTimes(1);
    unmount();
    svc.getCreditsOverview.mockResolvedValue(null);
    render(<CreditsPage />);
    expect(await screen.findByText('No se pudieron cargar los créditos.')).toBeTruthy();
  });
});
