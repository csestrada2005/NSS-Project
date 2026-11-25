import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { setForgeLang } from '@/i18n/forge/lang';

// N2/1 (2026-10-31): borrar un proyecto muestra «Eliminando…» en su tarjeta y avisa cuando termina.
const { deleteProject, toastSuccess, toastError, confirmDelete } = vi.hoisted(() => ({
  deleteProject: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  confirmDelete: vi.fn(async () => true),
}));

const PROJECTS = [
  { id: 'p1', name: 'Priority', description: null, created_at: '2026-10-01', updated_at: '2026-10-02', deployment_url: null, preview_html: null },
  { id: 'p2', name: 'Otro', description: null, created_at: '2026-10-01', updated_at: '2026-10-01', deployment_url: null, preview_html: null },
];

vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => ({ data: PROJECTS, error: null }) }) }) }) }),
      },
    }),
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, loading: false }) }));
vi.mock('@/services/ProjectMemoryService', () => ({ ProjectMemoryService: { getProjectSummaries: async () => new Map() } }));
vi.mock('@/services/ProjectDBService', () => ({ projectDBService: { deleteProject } }));
vi.mock('@/components/forge/confirmProjectDelete', () => ({ confirmProjectDelete: confirmDelete }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: { success: toastSuccess, error: toastError } }));
vi.mock('@/components/forge/CreditBalance', () => ({ default: () => null }));
vi.mock('@/components/forge/OrphanDatabasesCard', () => ({ OrphanDatabasesCard: () => null }));
vi.mock('@/components/forge/NewProjectModal', () => ({ default: () => null }));
vi.mock('@/components/forge/ShareProjectModal', () => ({ ShareProjectModal: () => null }));
vi.mock('@/components/forge/LangToggle', () => ({ LangToggle: () => null }));
vi.mock('@/hooks/useIsPhone', () => ({ useIsPhone: () => false }));

import ForgeDashboard from './ForgeDashboard';

const open = async () => {
  render(<MemoryRouter><ForgeDashboard /></MemoryRouter>);
  await screen.findByText('Priority', {}, { timeout: 4000 });
};

describe('ForgeDashboard · borrar un proyecto', () => {
  beforeEach(() => {
    setForgeLang('es');
    deleteProject.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it('mientras se borra, su tarjeta dice «Eliminando…»; al terminar sale el aviso y la tarjeta desaparece', async () => {
    let finish: (v: { ok: boolean }) => void = () => {};
    deleteProject.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await open();

    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar proyecto' })[0]);
    expect(await screen.findByTestId('deleting-overlay')).toHaveTextContent('Eliminando');
    expect(screen.getAllByTestId('deleting-overlay')).toHaveLength(1); // solo la tarjeta que se borra
    expect(toastSuccess).not.toHaveBeenCalled();

    finish({ ok: true });
    await waitFor(() => expect(screen.queryByText('Priority')).toBeNull());
    expect(screen.queryByTestId('deleting-overlay')).toBeNull();
    expect(toastSuccess).toHaveBeenCalledWith('Proyecto eliminado con éxito.');
  });

  it('si falla, la tarjeta vuelve a la normalidad y sale el error de siempre', async () => {
    deleteProject.mockResolvedValue({ ok: false });
    await open();
    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar proyecto' })[0]);
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.queryByTestId('deleting-overlay')).toBeNull();
    expect(screen.getByText('Priority')).toBeInTheDocument();
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
