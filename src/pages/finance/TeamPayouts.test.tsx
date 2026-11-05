import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getTeamPayouts: vi.fn(), addTeamPayout: vi.fn(), deleteTeamPayout: vi.fn(), requestTeamPayout: vi.fn(), setTeamPayoutStatus: vi.fn(), updateTeamPayout: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/services/AdminService', () => ({ AdminService: { getTeam: async () => [] } }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import TeamPayouts from './TeamPayouts';

const row = (o: object) => ({ id: 'x1', person_id: 'p', person_name: 'Ana', person_role: 'dev', concept: 'Luna', amount: 2000, status: 'por_pagar', paid_at: null, created_at: '2026-11-03T10:00:00Z', ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getTeamPayouts.mockResolvedValue([row({}), row({ id: 'x2', concept: 'Sol', status: 'pagado', paid_at: '2026-11-04T10:00:00Z' })]);
});

describe('TeamPayouts: corregir un pago', () => {
  it('un pago por pagar se edita; uno ya pagado no tiene Editar ni Borrar', async () => {
    svc.updateTeamPayout.mockResolvedValue('ok');
    render(<TeamPayouts manage />);
    await screen.findByText('Sol');
    expect(screen.getAllByText('Editar')).toHaveLength(1);
    expect(screen.getAllByText('Borrar')).toHaveLength(1);
    fireEvent.click(screen.getByText('Editar'));
    await screen.findByText('Guardar');
    fireEvent.change(document.getElementById('ie-amount') as HTMLInputElement, { target: { value: '2500' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.updateTeamPayout).toHaveBeenCalledWith('x1', 2500, 'Luna'));
  });

  it('si la base dice que ya se pagó, avisa y no cierra el formulario', async () => {
    svc.updateTeamPayout.mockResolvedValue('paid');
    render(<TeamPayouts manage />);
    fireEvent.click(await screen.findByText('Editar'));
    fireEvent.click(await screen.findByText('Guardar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ese pago ya está pagado, así que no se puede cambiar.'));
  });
});
