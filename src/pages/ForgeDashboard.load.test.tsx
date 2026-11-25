import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { setForgeLang } from '@/i18n/forge/lang';

// N6 (2026-10-31): /forge carga ligera (sin preview_html), no recarga al volver a la pestaña, recuerda la lista y pide los resúmenes de una vez.
const { listSelect, summaryIn, previewSelect, authState } = vi.hoisted(() => ({
  listSelect: vi.fn(),
  summaryIn: vi.fn(),
  previewSelect: vi.fn(),
  authState: { user: { id: 'u1' } as { id: string } },
}));

const PROJECTS = [
  { id: 'p1', name: 'Priority', description: null, created_at: '2026-10-01', updated_at: '2026-10-02', deployment_url: null },
  { id: 'p2', name: 'Otro', description: null, created_at: '2026-10-01', updated_at: '2026-10-01', deployment_url: null },
];

vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        from: (table: string) => {
          if (table === 'forge_projects') {
            return {
              select: (cols: string) => {
                if (cols === 'preview_html') {
                  previewSelect(cols);
                  return { eq: () => ({ maybeSingle: async () => ({ data: { preview_html: '<html>vista</html>' } }) }) };
                }
                listSelect(cols);
                return { eq: () => ({ eq: () => ({ order: async () => ({ data: PROJECTS, error: null }) }) }) };
              },
            };
          }
          // forge_project_memory
          return {
            select: () => ({
              in: async (col: string, ids: string[]) => {
                summaryIn(col, ids);
                return { data: [{ project_id: 'p1', component_registry: [1, 2, 3], route_map: [1], tech_stack: {}, updated_at: 'x' }], error: null };
              },
            }),
          };
        },
      },
    }),
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: authState.user, loading: false }) }));
vi.mock('@/services/ProjectDBService', () => ({ projectDBService: { deleteProject: vi.fn() } }));
vi.mock('@/components/forge/confirmProjectDelete', () => ({ confirmProjectDelete: async () => true }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/forge/CreditBalance', () => ({ default: () => null }));
vi.mock('@/components/forge/OrphanDatabasesCard', () => ({ OrphanDatabasesCard: () => null }));
vi.mock('@/components/forge/NewProjectModal', () => ({ default: () => null }));
vi.mock('@/components/forge/ShareProjectModal', () => ({ ShareProjectModal: () => null }));
vi.mock('@/components/forge/LangToggle', () => ({ LangToggle: () => null }));
vi.mock('@/hooks/useIsPhone', () => ({ useIsPhone: () => false }));

import ForgeDashboard from './ForgeDashboard';

const mount = () => render(<MemoryRouter><ForgeDashboard /></MemoryRouter>);

describe('ForgeDashboard · carga', () => {
  beforeEach(() => {
    setForgeLang('es');
    listSelect.mockClear();
    summaryIn.mockClear();
    previewSelect.mockClear();
    authState.user = { id: 'u1' };
  });

  it('la lista no pide preview_html; las vistas se piden por tarjeta y los resúmenes en UNA petición', async () => {
    mount();
    await screen.findByText('Priority', {}, { timeout: 4000 });
    expect(listSelect).toHaveBeenCalledTimes(1);
    expect(listSelect.mock.calls[0][0]).not.toContain('preview_html');
    // una por tarjeta (jsdom no tiene IntersectionObserver: se piden al montar)
    await waitFor(() => expect(previewSelect).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(summaryIn).toHaveBeenCalledTimes(1));
    expect(summaryIn).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    await screen.findByText(/3 componentes/);
  });

  it('un aviso de sesión con el mismo usuario (otro objeto, mismo id) NO vuelve a pedir la lista', async () => {
    const view = mount();
    await screen.findByText('Priority', {}, { timeout: 4000 });
    const before = listSelect.mock.calls.length;
    authState.user = { id: 'u1' }; // Supabase renueva el objeto al volver a la pestaña
    view.rerender(<MemoryRouter><ForgeDashboard /></MemoryRouter>);
    await new Promise((r) => setTimeout(r, 50));
    expect(listSelect.mock.calls.length).toBe(before);
    expect(screen.getByText('Priority')).toBeInTheDocument();
  });

  it('al volver a /forge la lista se ve al instante (sin cargador) y se revalida en silencio', async () => {
    const first = mount();
    await screen.findByText('Priority', {}, { timeout: 4000 });
    first.unmount();
    const callsBefore = listSelect.mock.calls.length;
    mount();
    expect(screen.getByText('Priority')).toBeInTheDocument(); // síncrono: viene de la caché
    await waitFor(() => expect(listSelect.mock.calls.length).toBe(callsBefore + 1));
    expect(screen.getByText('Priority')).toBeInTheDocument();
  });
});
