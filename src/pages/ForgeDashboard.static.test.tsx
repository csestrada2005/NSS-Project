import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { setForgeLang } from '@/i18n/forge/lang';

// B6b: la tarjeta de un sitio importado (kind 'static') muestra su vista previa viva; la de un proyecto generado sigue con su HTML compilado.
const { previewSelect, staticPreview } = vi.hoisted(() => ({ previewSelect: vi.fn(), staticPreview: vi.fn() }));

const PROJECTS = [
  { id: 'g1', name: 'Generado', description: null, created_at: '2026-10-01', updated_at: '2026-10-02', deployment_url: null, kind: 'generated' },
  { id: 's1', name: 'Importado', description: null, created_at: '2026-10-01', updated_at: '2026-10-01', deployment_url: null, kind: 'static' },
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
                  return { eq: (_c: string, id: string) => { previewSelect(id); return { maybeSingle: async () => ({ data: { preview_html: '<html>vista</html>' } }) }; } };
                }
                return { eq: () => ({ eq: () => ({ order: async () => ({ data: PROJECTS, error: null }) }) }) };
              },
            };
          }
          return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
        },
      },
    }),
  },
}));
vi.mock('@/services/PlatformService', () => ({
  platformService: { staticImportEnabledCached: () => false, staticImportEnabled: async () => false, staticPreview },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, loading: false }) }));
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

describe('ForgeDashboard · miniatura de sitios importados', () => {
  beforeEach(() => { setForgeLang('es'); previewSelect.mockClear(); staticPreview.mockReset(); });

  it('el sitio importado usa la dirección de su vista previa; el generado sigue con su HTML', async () => {
    staticPreview.mockResolvedValue({ available: true, url: 'https://tok.preview.test/', isolated: true });
    const { container } = mount();
    await screen.findByText('Importado', {}, { timeout: 4000 });
    await waitFor(() => expect(container.querySelectorAll('iframe')).toHaveLength(2));
    const frames = [...container.querySelectorAll('iframe')];
    expect(frames.filter((f) => f.getAttribute('src') === 'https://tok.preview.test/')).toHaveLength(1);
    expect(frames.filter((f) => (f.getAttribute('srcdoc') ?? '').includes('vista'))).toHaveLength(1);
    expect(staticPreview).toHaveBeenCalledTimes(1);
    expect(staticPreview).toHaveBeenCalledWith('s1');
    expect(previewSelect).toHaveBeenCalledTimes(1);          // el importado no pide preview_html
    expect(previewSelect).toHaveBeenCalledWith('g1');
  });

  it('vista previa apagada o con fallo: el sitio importado se queda con el icono y sin error visible', async () => {
    PROJECTS[1].id = 's2';                                   // el cargador recuerda por proyecto: otro id para no heredar la dirección de la prueba anterior
    staticPreview.mockResolvedValue({ available: false, reason: 'NO_PREVIEW_HOST' });
    const { container } = mount();
    await screen.findByText('Importado', {}, { timeout: 4000 });
    await waitFor(() => expect(staticPreview).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelectorAll('iframe')).toHaveLength(1));   // solo el generado
    expect(container.querySelector('iframe[src]')).toBeNull();
  });
});
