import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ getTeam: vi.fn() }));
const svc = vi.hoisted(() => ({ getTeamBusiness: vi.fn(), setMonthlyTarget: vi.fn(), getAllMemberProfiles: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import TeamPage from './TeamPage';

beforeEach(() => {
  vi.clearAllMocks();
  admin.getTeam.mockResolvedValue([
    { id: 'v1', full_name: 'Vera', email: 'v1@nebustudio.com', role: 'vendedor', pending_role: null, last_seen: null, avatar_url: null },
    { id: 'm1', full_name: 'Marta', email: 'm1@nebustudio.com', role: 'marketing', pending_role: null, last_seen: null, avatar_url: null },
  ]);
  svc.getTeamBusiness.mockResolvedValue({ leads: [{ owner_id: 'v1', status: 'new' }], deals: [], targets: [{ user_id: 'v1', target: 20000 }] });
  svc.setMonthlyTarget.mockResolvedValue(true);
  svc.getAllMemberProfiles.mockResolvedValue([
    { profile_id: 'v1', full_name: 'Vera', age: 28, personality: { axes: { communication: 1, rhythm: 0, structure: 0.5, energy: 0 } }, completed_at: '2026-11-02T00:00:00Z' },
  ]);
});

describe('TeamPage', () => {
  it('lista al equipo; sólo los vendedores traen meta editable y números', async () => {
    render(<TeamPage />);
    expect(await screen.findByText('Vera')).toBeTruthy();
    expect(screen.getByText('Marta')).toBeTruthy();
    expect(screen.getAllByRole('spinbutton')).toHaveLength(1);
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('20000');
  });

  it('guardar la meta la manda al servicio con el vendedor correcto; un valor inválido no se manda', async () => {
    render(<TeamPage />);
    const input = await screen.findByRole('spinbutton');
    fireEvent.change(input, { target: { value: '-3' } });
    fireEvent.click(screen.getByText('Guardar'));
    expect(svc.setMonthlyTarget).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '30000' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.setMonthlyTarget).toHaveBeenCalledWith('v1', 30000, expect.any(Date)));
    expect(toast.success).toHaveBeenCalledWith('Meta guardada.');
  });

  it('si el servidor falla al cargar, dice que no pudo en lugar de quedarse en blanco', async () => {
    admin.getTeam.mockRejectedValue(new Error('403'));
    render(<TeamPage />);
    expect(await screen.findByText('No se pudo cargar el equipo.')).toBeTruthy();
  });
});

describe('TeamPage: perfil de cada persona', () => {
  it('quien contestó la encuesta tiene «Ver» (edad y los 4 ejes); quien no, dice «Sin encuesta»', async () => {
    render(<TeamPage />);
    await screen.findByText('Vera');
    expect(screen.getAllByText('Sin encuesta')).toHaveLength(1);        // Marta
    fireEvent.click(screen.getByText('Ver'));
    expect(screen.getByText('28')).toBeTruthy();
    for (const axis of ['Comunicación', 'Ritmo', 'Estructura', 'Energía']) expect(screen.getByText(axis)).toBeTruthy();
  });
});
