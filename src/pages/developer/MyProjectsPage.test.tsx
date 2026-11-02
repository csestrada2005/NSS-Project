import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getMyGroups: vi.fn(), getGroupPeople: vi.fn(), getProjectUpdates: vi.fn(), addProjectUpdate: vi.fn(), getChangeRequests: vi.fn(), getClientFiles: vi.fn(), getClientFileUrl: vi.fn(), getTranscripts: vi.fn(), createTranscript: vi.fn(), updateTranscript: vi.fn(), deleteTranscript: vi.fn(), getTranscriptFileUrl: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dev1' }, profile: { role: 'dev' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import MyProjectsPage from './MyProjectsPage';

const grp = (o: object) => ({ id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'v1', created_at: '2026-11-02T09:00:00Z', ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getMyGroups.mockResolvedValue([grp({}), grp({ id: 'g2', name: 'General', kind: 'team' })]);
  svc.getGroupPeople.mockResolvedValue([{ profile_id: 'v1', full_name: 'Vera', email: null, role: 'vendedor' }, { profile_id: 'dev1', full_name: 'Dani', email: null, role: 'dev' }]);
  svc.getProjectUpdates.mockResolvedValue([{ id: 'u1', group_id: 'g1', author_id: 'dev1', body: 'Portada lista', created_at: '2026-11-02T10:00:00Z' }]);
  svc.addProjectUpdate.mockResolvedValue(true);
  svc.getTranscripts.mockResolvedValue([{ id: 't1', group_id: 'g1', title: 'Kickoff', call_date: '2026-11-01', body: 'hola', file_path: null, file_name: null, shared_with_client: false, uploaded_by: 'dev1', created_at: '2026-11-01T10:00:00Z' }]);
  svc.getChangeRequests.mockResolvedValue([{ id: 'r1', group_id: 'g1', author_id: 'c1', body: 'Cambiar el logo', created_at: '2026-11-02T11:00:00Z' }]);
  svc.getClientFiles.mockResolvedValue([{ id: 'f1', group_id: 'g1', uploader_id: 'c1', kind: 'link', name: 'Referencia', path: null, url: 'https://nebu.mx/ref', created_at: '2026-11-02T11:00:00Z' }]);
});

describe('MyProjectsPage', () => {
  it('muestra sólo grupos de proyecto (no General), con su vendedor y sus updates con autor', async () => {
    render(<MyProjectsPage />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(screen.queryByText('General')).toBeNull();
    expect(await screen.findByText(/Vera/)).toBeTruthy();
    expect(await screen.findByText('Portada lista')).toBeTruthy();
    expect(screen.getByText(/Dani · /)).toBeTruthy();
  });

  it('el equipo ve los cambios pedidos y los archivos del cliente', async () => {
    render(<MyProjectsPage />);
    expect(await screen.findByText(/Cambiar el logo/)).toBeTruthy();
    expect(await screen.findByText(/Referencia/)).toBeTruthy();
  });

  it('cada proyecto trae sus transcripts', async () => {
    render(<MyProjectsPage />);
    expect(await screen.findByText('Kickoff')).toBeTruthy();
    expect(svc.getTranscripts).toHaveBeenCalledWith('g1');
  });

  it('sin proyectos explica cuándo llega uno', async () => {
    svc.getMyGroups.mockResolvedValue([]);
    render(<MyProjectsPage />);
    expect(await screen.findByText(/El admin te agrega cuando se gana un deal/)).toBeTruthy();
  });

  it('publicar manda el texto con su id como autor y limpia la caja; vacío no manda', async () => {
    render(<MyProjectsPage />);
    const box = await screen.findByLabelText('Escribe un update…');
    const btn = screen.getByText('Publicar update');
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: '  Ya quedó el login  ' } });
    fireEvent.click(btn);
    await waitFor(() => expect(svc.addProjectUpdate).toHaveBeenCalledWith('g1', 'dev1', 'Ya quedó el login'));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe(''));
  });

  it('si falla el guardado avisa y NO borra el texto', async () => {
    svc.addProjectUpdate.mockResolvedValue(false);
    render(<MyProjectsPage />);
    const box = await screen.findByLabelText('Escribe un update…');
    fireEvent.change(box, { target: { value: 'No pierdas esto' } });
    fireEvent.click(screen.getByText('Publicar update'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((box as HTMLTextAreaElement).value).toBe('No pierdas esto');
  });
});
