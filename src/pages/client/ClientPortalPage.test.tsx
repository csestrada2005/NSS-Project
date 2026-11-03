import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getPlan: vi.fn(), getMyGroups: vi.fn(), getProjectUpdates: vi.fn(), getClientPreview: vi.fn(), getChangeRequests: vi.fn(), addChangeRequest: vi.fn(),
  addClientLink: vi.fn(), uploadClientFile: vi.fn(), getClientFiles: vi.fn(), getClientFileUrl: vi.fn(),
  getTranscripts: vi.fn(), createTranscript: vi.fn(), updateTranscript: vi.fn(), deleteTranscript: vi.fn(), getTranscriptFileUrl: vi.fn(), getGroupPeople: vi.fn(),
  CLIENT_FILE_MAX_BYTES: 10 * 1024 * 1024, CLIENT_FILE_TYPES: ['application/pdf', 'image/png'],
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'cli' }, profile: { role: 'cliente' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import ClientPortalPage from './ClientPortalPage';

beforeEach(() => {
  vi.clearAllMocks();
  svc.getPlan.mockResolvedValue(null);
  svc.getMyGroups.mockResolvedValue([{ id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'v1', created_at: '2026-11-02T09:00:00Z' }]);
  svc.getProjectUpdates.mockResolvedValue([{ id: 'u1', group_id: 'g1', author_id: 'dev', body: 'Portada lista', created_at: '2026-11-02T10:00:00Z' }]);
  svc.getClientPreview.mockResolvedValue({ html: '<html><body>hola</body></html>', published_at: '2026-11-02T10:30:00Z' });
  svc.getChangeRequests.mockResolvedValue([]);
  svc.addChangeRequest.mockResolvedValue(true);
  svc.addClientLink.mockResolvedValue(true);
  svc.uploadClientFile.mockResolvedValue(true);
  svc.getClientFiles.mockResolvedValue([]);
  svc.getTranscripts.mockResolvedValue([{ id: 't1', group_id: 'g1', title: 'Kickoff', call_date: '2026-11-01', body: 'hola', file_path: null, file_name: null, shared_with_client: true, uploaded_by: 'dev', created_at: '2026-11-01T10:00:00Z' }]);
});

describe('ClientPortalPage', () => {
  it('muestra avances y la versión publicada en un iframe aislado (sin allow-same-origin)', async () => {
    render(<ClientPortalPage />);
    expect(await screen.findByText('Portada lista')).toBeTruthy();
    const frame = await screen.findByTitle('Sitio Luna');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-modals');
    expect(frame.getAttribute('srcdoc')).toContain('hola');
  });

  it('sin versión publicada avisa que aún no hay nada que revisar y no pinta iframe', async () => {
    svc.getClientPreview.mockResolvedValue(null);
    render(<ClientPortalPage />);
    expect(await screen.findByText(/Aún no hay versión para revisar/)).toBeTruthy();
    expect(screen.queryByTitle('Sitio Luna')).toBeNull();
  });

  it('muestra los transcripts del proyecto como cliente: el equipo aparece como «Equipo» y no se consulta a los miembros', async () => {
    render(<ClientPortalPage />);
    expect(await screen.findByText('Kickoff')).toBeTruthy();
    expect(screen.getByText(/Equipo/)).toBeTruthy();
    expect(svc.getGroupPeople).not.toHaveBeenCalled();
  });

  it('mientras llegan los avances y los cambios pedidos NO dice «vacío» (antes mentía unos segundos); al llegar, muestra lo real', async () => {
    let releaseUpdates: (v: unknown) => void = () => undefined;
    svc.getProjectUpdates.mockReturnValue(new Promise((r) => { releaseUpdates = r; }));
    svc.getChangeRequests.mockReturnValue(new Promise(() => undefined));
    render(<ClientPortalPage />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(screen.queryByText(/Aún no hay avances/)).toBeNull();
    expect(screen.queryByText(/Aún no has pedido cambios/)).toBeNull();
    releaseUpdates([{ id: 'u1', group_id: 'g1', author_id: 'dev', body: 'Portada lista', created_at: '2026-11-02T10:00:00Z' }]);
    expect(await screen.findByText('Portada lista')).toBeTruthy();
  });

  it('sin proyectos explica que aparecerá cuando arranque', async () => {
    svc.getMyGroups.mockResolvedValue([]);
    render(<ClientPortalPage />);
    expect(await screen.findByText(/Aún no tienes proyectos/)).toBeTruthy();
  });

  it('pedir un cambio manda el texto con su id; si falla avisa y no borra el texto', async () => {
    render(<ClientPortalPage />);
    const box = await screen.findByLabelText('Describe qué te gustaría cambiar…');
    fireEvent.change(box, { target: { value: 'Quiero otro logo' } });
    svc.addChangeRequest.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByText('Enviar petición'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((box as HTMLTextAreaElement).value).toBe('Quiero otro logo');
    fireEvent.click(screen.getByText('Enviar petición'));
    await waitFor(() => expect(svc.addChangeRequest).toHaveBeenLastCalledWith('g1', 'cli', 'Quiero otro logo'));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe(''));
  });

  it('enlaces: sólo http(s); uno válido se guarda', async () => {
    render(<ClientPortalPage />);
    fireEvent.change(await screen.findByLabelText('Nombre del enlace'), { target: { value: 'Ref' } });
    fireEvent.change(screen.getByLabelText('https://…'), { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByText('Agregar enlace'));
    expect(svc.addClientLink).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('https://…'), { target: { value: 'https://nebu.mx/ref' } });
    fireEvent.click(screen.getByText('Agregar enlace'));
    await waitFor(() => expect(svc.addClientLink).toHaveBeenCalledWith('g1', 'cli', 'Ref', 'https://nebu.mx/ref'));
  });

  it('archivos: un tipo o tamaño no permitido se rechaza sin subir; uno válido se sube', async () => {
    render(<ClientPortalPage />);
    const input = await screen.findByLabelText('Elegir archivo');
    fireEvent.change(input, { target: { files: [new File(['x'], 'virus.exe', { type: 'application/x-msdownload' })] } });
    expect(svc.uploadClientFile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    fireEvent.change(input, { target: { files: [new File(['x'], 'brief.pdf', { type: 'application/pdf' })] } });
    await waitFor(() => expect(svc.uploadClientFile).toHaveBeenCalledWith('g1', 'cli', expect.any(File)));
  });

  it('muestra su plan: sólo lo que se le vendió (sin anuncios), con horas y sin datos internos', async () => {
    svc.getPlan.mockResolvedValue({
      access: 'client', start_date: '2026-11-03', month: 2, hours_month: 3, hours_bag: 8, forge_project_id: null,
      items: [
        { component: 'web', included: true, status: 'pendiente', detail: null, state: 'publicado' },
        { component: 'sistema', included: true, status: 'pendiente', detail: null, state: 'en_forge' },
        { component: 'mejoras', included: true, status: 'pendiente', detail: null, state: 'pendiente' },
      ],
      entries: [{ component: 'reporte', on_date: '2026-11-06' }],
    });
    render(<ClientPortalPage />);
    expect(await screen.findByText('Página web')).toBeTruthy();
    expect(screen.getByText('Publicado')).toBeTruthy();
    expect(screen.getByText('En Forge')).toBeTruthy();
    expect(screen.queryByText('Anuncios')).toBeNull();
    expect(screen.getByText(/Horas usadas este mes/).textContent).toContain('3');
    expect(screen.queryByText('Registrar horas')).toBeNull();
    expect(screen.queryByText(/Proveedor/)).toBeNull();
  });
});
