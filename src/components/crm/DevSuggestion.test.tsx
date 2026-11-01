import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ getTeam: vi.fn() }));
const svc = vi.hoisted(() => ({ addGroupMember: vi.fn(), getAllMemberProfiles: vi.fn(), getProjectGroupLoad: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));

import DevSuggestion from './DevSuggestion';

const axes = (o = {}) => ({ communication: 0, rhythm: 0, structure: 0, energy: 0, ...o });
const profile = (id: string, a: object | null) => ({ profile_id: id, full_name: id, age: 30, personality: a ? { axes: a } : {}, completed_at: '2026-11-02T00:00:00Z' });
const dev = (id: string, name: string) => ({ id, full_name: name, email: `${id}@nebustudio.com`, role: 'dev', pending_role: null, last_seen: null, avatar_url: null });
const setup = () => render(<DevSuggestion groupId="g1" sellerId="seller" adminId="adm" lang="es" onAdded={onAdded} />);
const onAdded = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  svc.addGroupMember.mockResolvedValue(true);
  svc.getProjectGroupLoad.mockResolvedValue({});
  admin.getTeam.mockResolvedValue([dev('d1', 'Dani'), dev('d2', 'Lalo'), { ...dev('v', 'Vera'), role: 'vendedor' }]);
});

describe('DevSuggestion', () => {
  it('sugiere primero al desarrollador más parecido al vendedor, con su afinidad; al confirmar lo agrega con el id del admin', async () => {
    svc.getAllMemberProfiles.mockResolvedValue([profile('seller', axes({ communication: 1 })), profile('d1', axes({ communication: 1 })), profile('d2', axes())]);
    setup();
    expect(await screen.findByText(/Dani/)).toBeTruthy();
    expect(screen.getByText(/100% afinidad/)).toBeTruthy();
    expect(screen.getByText(/65% afinidad/)).toBeTruthy();
    fireEvent.click(screen.getAllByText('Agregar al grupo')[0]);
    await waitFor(() => expect(svc.addGroupMember).toHaveBeenCalledWith('g1', 'd1', 'adm'));
    expect(onAdded).toHaveBeenCalled();
  });

  it('un desarrollador con 3 proyectos abiertos no se sugiere; un vendedor (no dev) tampoco', async () => {
    svc.getAllMemberProfiles.mockResolvedValue([profile('seller', axes()), profile('d1', axes()), profile('d2', axes()), profile('v', axes())]);
    svc.getProjectGroupLoad.mockResolvedValue({ d1: 3, d2: 1 });
    setup();
    expect(await screen.findByText(/Lalo/)).toBeTruthy();
    expect(screen.queryByText(/Dani/)).toBeNull();
    expect(screen.queryByText(/Vera/)).toBeNull();
  });

  it('vendedor sin cuestionario: lo dice y manda a elegir a mano (sin botones de agregar)', async () => {
    svc.getAllMemberProfiles.mockResolvedValue([profile('d1', axes())]);
    setup();
    expect(await screen.findByText(/aún no contesta el cuestionario/)).toBeTruthy();
    expect(screen.queryByText('Agregar al grupo')).toBeNull();
  });

  it('ningún desarrollador con cuestionario: lo dice', async () => {
    svc.getAllMemberProfiles.mockResolvedValue([profile('seller', axes())]);
    setup();
    expect(await screen.findByText(/Ningún desarrollador está disponible/)).toBeTruthy();
  });

  it('si agregar falla avisa y no recarga', async () => {
    svc.getAllMemberProfiles.mockResolvedValue([profile('seller', axes()), profile('d1', axes())]);
    svc.addGroupMember.mockResolvedValue(false);
    setup();
    fireEvent.click((await screen.findAllByText('Agregar al grupo'))[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(onAdded).not.toHaveBeenCalled();
  });
});
