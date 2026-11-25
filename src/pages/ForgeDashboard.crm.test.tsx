import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { setForgeLang } from '@/i18n/forge/lang';

// «Crear en Forge» bloque 2 (2026-11-03): /forge?crmGroup=<grupo> abre «Nuevo proyecto» prellenado, o el proyecto si ya existe.
const { svc, toast, auth } = vi.hoisted(() => ({
  auth: { role: 'dev' as string | null },
  svc: { getGroupBrief: vi.fn(), getClientFilesAsFiles: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: { getInstance: () => ({ client: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }), in: async () => ({ data: [], error: null }) }) }) } }) },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dev1' }, profile: auth.role ? { role: auth.role } : null, loading: false }) }));
vi.mock('@/hooks/useIsPhone', () => ({ useIsPhone: () => false }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: toast }));
vi.mock('@/components/forge/CreditBalance', () => ({ default: () => null }));
vi.mock('@/components/forge/OrphanDatabasesCard', () => ({ OrphanDatabasesCard: () => null }));
vi.mock('@/components/forge/ShareProjectModal', () => ({ ShareProjectModal: () => null }));
vi.mock('@/components/forge/LangToggle', () => ({ LangToggle: () => null }));
vi.mock('@/components/forge/NewProjectModal', () => ({
  default: ({ crm }: { crm?: { groupId: string; name: string; files: File[] } }) => <div data-testid="modal">{crm ? `${crm.groupId}|${crm.name}|${crm.files.length}` : 'libre'}</div>,
}));

import ForgeDashboard from './ForgeDashboard';

const mount = (url: string) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/forge" element={<ForgeDashboard />} />
      <Route path="/studio/:id" element={<p>editor</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('ForgeDashboard · desde el CRM', () => {
  beforeEach(() => {
    setForgeLang('es');
    vi.clearAllMocks();
    auth.role = 'dev';
    svc.getClientFilesAsFiles.mockResolvedValue([new File(['x'], 'logo.png', { type: 'image/png' })]);
  });

  it('Por iniciar: abre «Nuevo proyecto» con el grupo, la compañía y los archivos del cliente', async () => {
    svc.getGroupBrief.mockResolvedValue({ company: 'Luna SA', scope: null, timeline: null, deadline: null, forge_project_id: null });
    mount('/forge?crmGroup=g1');
    expect((await screen.findByTestId('modal')).textContent).toBe('g1|Luna SA|1');
  });

  it('ya creado: va directo al proyecto y NO abre el modal', async () => {
    svc.getGroupBrief.mockResolvedValue({ company: 'Luna SA', scope: null, timeline: null, deadline: null, forge_project_id: 'fp1' });
    mount('/forge?crmGroup=g1');
    expect(await screen.findByText('editor')).toBeTruthy();
    expect(screen.queryByTestId('modal')).toBeNull();
  });

  it('sin acceso al grupo: avisa y no abre nada', async () => {
    svc.getGroupBrief.mockResolvedValue(null);
    mount('/forge?crmGroup=g1');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No tienes acceso a ese proyecto de cliente.'));
    expect(screen.queryByTestId('modal')).toBeNull();
    expect(svc.getClientFilesAsFiles).not.toHaveBeenCalled();
  });

  it('sin crmGroup no consulta el CRM (el flujo normal no cambia)', async () => {
    mount('/forge');
    await new Promise((r) => setTimeout(r, 50));
    expect(svc.getGroupBrief).not.toHaveBeenCalled();
  });

  it('bloque 3: un dev no ve «Nuevo proyecto» y sí su mensaje; admin y usuarios sin rol del CRM siguen viéndolo', async () => {
    mount('/forge');
    expect(await screen.findByText('Aún no tienes proyectos. El admin te agrega cuando se gana un deal.')).toBeTruthy();
    expect(screen.queryByText('Nuevo proyecto')).toBeNull();
    for (const role of ['admin', null]) {
      auth.role = role;
      const view = mount('/forge');
      await waitFor(() => expect(screen.getAllByText('Nuevo proyecto').length).toBeGreaterThan(0));
      view.unmount();
    }
  });
});
