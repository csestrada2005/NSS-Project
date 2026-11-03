import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getMyGroups: vi.fn(), getPreviewGroupForProject: vi.fn(), publishClientPreview: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ lang: 'es' }) }));
vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ client: { auth: { getUser: async () => ({ data: { user: { id: 'dev1' } } }) } } }) } }));

import { PublishForClientModal } from './PublishForClientModal';

const grp = { id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'v1', created_at: '2026-11-02T09:00:00Z' };
beforeEach(() => {
  vi.clearAllMocks();
  svc.getMyGroups.mockResolvedValue([grp, { ...grp, id: 'g0', name: 'General', kind: 'team' }]);
  svc.getPreviewGroupForProject.mockResolvedValue(null);
  svc.publishClientPreview.mockResolvedValue(true);
});

describe('PublishForClientModal', () => {
  it('primera vez: elige el proyecto (sólo de proyecto, no General) y publica la foto con su id', async () => {
    const onClose = vi.fn();
    render(<PublishForClientModal projectId="p1" html="<html>x</html>" canPublish onClose={onClose} />);
    const select = await screen.findByRole('combobox');
    expect(optionLabels(select)).toEqual(['Elige un proyecto…', 'Sitio Luna']);
    expect((screen.getByText('Publicar') as HTMLButtonElement).disabled).toBe(true);
    pick(select, 'g1');
    fireEvent.click(screen.getByText('Publicar'));
    await waitFor(() => expect(svc.publishClientPreview).toHaveBeenCalledWith('g1', 'p1', 'dev1', '<html>x</html>'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('ya ligado: no pregunta, muestra el nombre y republica', async () => {
    svc.getPreviewGroupForProject.mockResolvedValue({ group_id: 'g1', published_at: '2026-11-02T10:00:00Z' });
    render(<PublishForClientModal projectId="p1" html="<html>y</html>" canPublish onClose={vi.fn()} />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByText('Publicar'));
    await waitFor(() => expect(svc.publishClientPreview).toHaveBeenCalledWith('g1', 'p1', 'dev1', '<html>y</html>'));
  });

  it('nació de «Crear en Forge» (sin publicación previa) y el dev tiene varios clientes: no pregunta y publica en SU cliente', async () => {
    svc.getMyGroups.mockResolvedValue([grp, { ...grp, id: 'g2', name: 'Panadería' }]);
    svc.getPreviewGroupForProject.mockResolvedValue({ group_id: 'g2' });
    render(<PublishForClientModal projectId="p9" html="<html>z</html>" canPublish onClose={vi.fn()} />);
    expect(await screen.findByText('Panadería')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByText('Publicar'));
    await waitFor(() => expect(svc.publishClientPreview).toHaveBeenCalledWith('g2', 'p9', 'dev1', '<html>z</html>'));
  });

  it('sin vista válida no deja publicar; si falla avisa que el cliente sigue con la anterior', async () => {
    const { unmount } = render(<PublishForClientModal projectId="p1" html="" canPublish={false} onClose={vi.fn()} />);
    expect(await screen.findByText(/no hay una vista válida/)).toBeTruthy();
    expect((screen.getByText('Publicar') as HTMLButtonElement).disabled).toBe(true);
    unmount();
    svc.getPreviewGroupForProject.mockResolvedValue({ group_id: 'g1', published_at: 'x' });
    svc.publishClientPreview.mockResolvedValue(false);
    render(<PublishForClientModal projectId="p1" html="<html/>" canPublish onClose={vi.fn()} />);
    await screen.findByText('Sitio Luna');
    fireEvent.click(screen.getByText('Publicar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});
