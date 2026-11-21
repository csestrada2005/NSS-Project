import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const nav = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }));
const svc = vi.hoisted(() => ({ getDevToday: vi.fn(), getPlan: vi.fn(), getGroupBrief: vi.fn(), getMyGroups: vi.fn(),getGroupPeople: vi.fn(), getProjectUpdates: vi.fn(), addProjectUpdate: vi.fn(), updateProjectUpdate: vi.fn(), deleteProjectUpdate: vi.fn(), getChangeRequests: vi.fn(), getClientFiles: vi.fn(), getClientFileUrl: vi.fn(), getTranscripts: vi.fn(), createTranscript: vi.fn(), updateTranscript: vi.fn(), deleteTranscript: vi.fn(), getTranscriptFileUrl: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dev1' }, profile: { role: 'dev' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import MyProjectsPage from './MyProjectsPage';

const grp = (o: object) => ({ id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'v1', created_at: '2026-11-02T09:00:00Z', ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getPlan.mockResolvedValue(null);
  svc.getDevToday.mockResolvedValue([]);
  svc.getGroupBrief.mockResolvedValue({ company: 'Luna SA', scope: 'Web con reservas', timeline: '6 semanas', deadline: '2026-12-15', forge_project_id: null });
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

  it('Por iniciar: muestra el brief y «Crear en Forge» lleva a Wyrd con el grupo', async () => {
    render(<MyProjectsPage />);
    expect(await screen.findByText('Por iniciar')).toBeTruthy();
    expect(screen.getByText('Web con reservas')).toBeTruthy();
    expect(screen.getByText('6 semanas')).toBeTruthy();
    fireEvent.click(screen.getByText('Crear en Forge'));
    expect(nav).toHaveBeenCalledWith('/forge?crmGroup=g1');
  });

  it('En Forge: dice «En Forge» y el botón abre el proyecto ya creado', async () => {
    svc.getGroupBrief.mockResolvedValue({ company: 'Luna SA', scope: null, timeline: null, deadline: null, forge_project_id: 'fp1' });
    render(<MyProjectsPage />);
    fireEvent.click(await screen.findByText('Abrir proyecto'));
    expect(screen.getByText('En Forge')).toBeTruthy();
    expect(nav).toHaveBeenCalledWith('/studio/fp1');
  });

  it('sin acceso al brief no hay tarjeta de brief ni botón', async () => {
    svc.getGroupBrief.mockResolvedValue(null);
    render(<MyProjectsPage />);
    await screen.findByText('Sitio Luna');
    expect(screen.queryByText('Crear en Forge')).toBeNull();
  });

  it('sin proyectos explica cuándo llega uno', async () => {
    svc.getMyGroups.mockResolvedValue([]);
    render(<MyProjectsPage />);
    expect(await screen.findByText(/El admin te agrega cuando se gana un deal/)).toBeTruthy();
  });

  it('publicar manda el texto con su id como autor y limpia la caja; vacío no manda', async () => {
    render(<MyProjectsPage />);
    const box = await screen.findByLabelText('Escribe un avance…');
    const btn = screen.getByText('Publicar avance');
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: '  Ya quedó el login  ' } });
    fireEvent.click(btn);
    await waitFor(() => expect(svc.addProjectUpdate).toHaveBeenCalledWith('g1', 'dev1', 'Ya quedó el login'));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe(''));
  });

  it('si falla el guardado avisa y NO borra el texto', async () => {
    svc.addProjectUpdate.mockResolvedValue(false);
    render(<MyProjectsPage />);
    const box = await screen.findByLabelText('Escribe un avance…');
    fireEvent.change(box, { target: { value: 'No pierdas esto' } });
    fireEvent.click(screen.getByText('Publicar avance'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((box as HTMLTextAreaElement).value).toBe('No pierdas esto');
  });
});

describe('MyProjectsPage: corregir un avance', () => {
  it('la caja se llama «Avances para el cliente» (no «update»)', async () => {
    render(<MyProjectsPage />);
    expect(await screen.findByText('Avances para el cliente')).toBeTruthy();
    expect(screen.queryByText(/update/i)).toBeNull();
  });

  it('el autor edita su avance; queda guardado con el texto nuevo', async () => {
    svc.updateProjectUpdate.mockResolvedValue(true);
    render(<MyProjectsPage />);
    const row = (await screen.findByText('Portada lista')).parentElement as HTMLElement;
    fireEvent.click(within(row).getByText('Editar'));
    const box = (await screen.findByDisplayValue('Portada lista')) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Portada y menú listos' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.updateProjectUpdate).toHaveBeenCalledWith('u1', 'Portada y menú listos'));
  });

  it('borrar pide confirmación; con «no» no borra; con «sí» borra', async () => {
    svc.deleteProjectUpdate.mockResolvedValue(true);
    render(<MyProjectsPage />);
    confirm.mockResolvedValueOnce(false);
    const row = (await screen.findByText('Portada lista')).parentElement as HTMLElement;
    fireEvent.click(within(row).getByText('Borrar'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(svc.deleteProjectUpdate).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(within(row).getByText('Borrar'));
    await waitFor(() => expect(svc.deleteProjectUpdate).toHaveBeenCalledWith('u1'));
  });

  it('el avance de otra persona no tiene Editar ni Borrar (el dev sólo toca los suyos)', async () => {
    svc.getProjectUpdates.mockResolvedValue([{ id: 'u2', group_id: 'g1', author_id: 'otro', body: 'Del admin', created_at: '2026-11-02T10:00:00Z' }]);
    render(<MyProjectsPage />);
    const row = (await screen.findByText('Del admin')).parentElement as HTMLElement;
    expect(within(row).queryByText('Editar')).toBeNull();
    expect(within(row).queryByText('Borrar')).toBeNull();
  });
});

describe('MyProjectsPage: «Qué me toca»', () => {
  const today = (o: object) => ({ group_id: 'g1', name: 'Sitio Luna', open_requests: [], plan_pending: [], hours_left: 8, last_update_at: null, no_update_7d: false, ...o });

  it('muestra pedidos sin atender, piezas del plan que faltan, horas de la bolsa y proyectos sin aviso en 7 días', async () => {
    svc.getDevToday.mockResolvedValue([today({ open_requests: [{ id: 'r9', body: 'Cambiar el botón', created_at: '2026-11-20T10:00:00Z' }], plan_pending: ['web', 'mejoras'], hours_left: 5, no_update_7d: true })]);
    render(<MyProjectsPage />);
    const box = await screen.findByTestId('dev-today');
    expect(await within(box).findByText('Cambiar el botón')).toBeTruthy();
    expect(within(box).getByText(/Web, Mejoras/)).toBeTruthy();
    expect(within(box).getByText(/5 horas por usar/)).toBeTruthy();
    expect(within(box).getByText('Sin aviso al cliente en 7 días')).toBeTruthy();
  });

  it('un proyecto sin nada pendiente no aparece; si no hay nada, dice «Estás al día»', async () => {
    svc.getDevToday.mockResolvedValue([today({})]);
    render(<MyProjectsPage />);
    const box = await screen.findByTestId('dev-today');
    expect(await within(box).findByText('Estás al día.')).toBeTruthy();
    expect(within(box).queryByText('Sitio Luna')).toBeNull();
  });

  it('si no se puede leer, lo dice en vez de mostrar «Estás al día»', async () => {
    svc.getDevToday.mockResolvedValue(null);
    render(<MyProjectsPage />);
    const box = await screen.findByTestId('dev-today');
    expect(await within(box).findByText('No se pudieron cargar tus pendientes.')).toBeTruthy();
    expect(within(box).queryByText('Estás al día.')).toBeNull();
  });
});
