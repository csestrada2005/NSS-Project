import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getMyGroups: vi.fn(), getGroupMessages: vi.fn(), sendGroupMessage: vi.fn(), deleteGroupMessage: vi.fn(), getGroupPeople: vi.fn(), markGroupRead: vi.fn(),
  addGroupMember: vi.fn(), subscribeGroupMessages: vi.fn(), getUnreadCounts: vi.fn(), getAllMemberProfiles: vi.fn(), getProjectGroupLoad: vi.fn(),
  getOfficeNow: vi.fn(), getTranscripts: vi.fn(), createTranscript: vi.fn(), updateTranscript: vi.fn(), deleteTranscript: vi.fn(), getTranscriptFileUrl: vi.fn(),
  getOlderGroupMessages: vi.fn(), getGroupMessagesBetween: vi.fn(), getGroupMessageById: vi.fn(), searchGroupMessages: vi.fn(), uploadGroupChatFile: vi.fn(), getGroupChatFileUrl: vi.fn(),
  GROUP_FILE_MAX_BYTES: 10 * 1024 * 1024, GROUP_FILE_TYPES: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain'], GROUP_PAGE: 50,
}));
const admin = vi.hoisted(() => ({ getTeam: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'vendedor' }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
const live = vi.hoisted(() => ({ push: null as null | ((m: unknown) => void), unsub: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('sonner', () => ({ toast }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ search: '' }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, profile: { role: auth.role } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import GroupsPage from './GroupsPage';

const msg = (o: object) => ({ id: 'm1', group_id: 'g1', author_id: 'fin', kind: 'user', body: 'hola', created_at: '2026-11-02T10:00:00Z', ...o });

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'vendedor';
  Element.prototype.scrollIntoView = vi.fn();
  svc.getMyGroups.mockResolvedValue([{ id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'me', created_at: '2026-11-02T09:00:00Z' }]);
  svc.getGroupMessages.mockResolvedValue([msg({ id: 's', author_id: null, kind: 'system', body: 'Deal ganado: "Sitio Luna" por $25,000' }), msg({})]);
  svc.getGroupPeople.mockResolvedValue([{ profile_id: 'me', full_name: 'Vera', email: null, role: 'vendedor' }, { profile_id: 'fin', full_name: 'Fina', email: null, role: 'finanzas' }]);
  svc.markGroupRead.mockResolvedValue(undefined);
  svc.sendGroupMessage.mockResolvedValue(true);
  svc.getUnreadCounts.mockResolvedValue({ g1: 2 });
  svc.addGroupMember.mockResolvedValue(true);
  svc.getOfficeNow.mockResolvedValue([]);
  svc.getAllMemberProfiles.mockResolvedValue([]);
  svc.getProjectGroupLoad.mockResolvedValue({});
  svc.getTranscripts.mockResolvedValue([{ id: 't1', group_id: 'g1', title: 'Kickoff', call_date: '2026-11-01', body: 'hola', file_path: null, file_name: null, shared_with_client: false, uploaded_by: 'fin', created_at: '2026-11-01T10:00:00Z' }]);
  svc.subscribeGroupMessages.mockImplementation((_id: string, cb: (m: unknown) => void) => { live.push = cb; return live.unsub; });
  admin.getTeam.mockResolvedValue([{ id: 'dev', full_name: 'Dani', email: 'd@nebustudio.com', role: 'dev' }, { id: 'fin', full_name: 'Fina', email: 'f@nebustudio.com', role: 'finanzas' }]);
});

const openChat = async () => { render(<GroupsPage />); fireEvent.click(await screen.findByText('Sitio Luna')); await screen.findByText(/Deal ganado/); };

describe('GroupsPage', () => {
  it('abrir un chat NO entra en ciclo: el servidor devuelve un objeto NUEVO de no leídos cada vez y aun así se pide una vez, no sin parar', async () => {
    svc.getUnreadCounts.mockImplementation(async () => ({ g1: 2 }));
    await openChat();
    await new Promise((r) => setTimeout(r, 400));
    expect(svc.getGroupMessages.mock.calls.length).toBeLessThanOrEqual(3);
    expect(svc.getGroupPeople.mock.calls.length).toBeLessThanOrEqual(3);
    expect(svc.subscribeGroupMessages.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('sin grupos explica cuándo se crea uno', async () => {
    svc.getMyGroups.mockResolvedValue([]);
    render(<GroupsPage />);
    expect(await screen.findByText(/Se crea uno cuando se gana un deal/)).toBeTruthy();
  });

  it('lista el grupo con sus no leídos; al abrirlo muestra el aviso del sistema y el mensaje con el NOMBRE de quien lo escribió, y lo marca leído', async () => {
    render(<GroupsPage />);
    expect(await screen.findByText('2')).toBeTruthy();                       // no leídos
    fireEvent.click(screen.getByText('Sitio Luna'));
    expect(await screen.findByText(/Deal ganado/)).toBeTruthy();
    expect(await screen.findByText(/Fina · /)).toBeTruthy();
    expect(screen.getByText('hola')).toBeTruthy();
    await waitFor(() => expect(svc.markGroupRead).toHaveBeenCalledWith('g1'));
    expect(svc.subscribeGroupMessages).toHaveBeenCalledWith('g1', expect.any(Function));
  });

  it('un mensaje que llega en tiempo real aparece sin recargar y no se duplica', async () => {
    await openChat();
    live.push!(msg({ id: 'm2', body: 'ya llegó el brief' }));
    expect(await screen.findByText('ya llegó el brief')).toBeTruthy();
    live.push!(msg({ id: 'm2', body: 'ya llegó el brief' }));
    expect(screen.getAllByText('ya llegó el brief')).toHaveLength(1);
  });

  it('enviar: con Enter manda el texto con el autor correcto; vacío no manda; Shift+Enter no manda', async () => {
    await openChat();
    const box = screen.getByLabelText('Escribe un mensaje…');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(svc.sendGroupMessage).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: 'revisen esto' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(svc.sendGroupMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(svc.sendGroupMessage).toHaveBeenCalledWith('g1', 'me', 'revisen esto'));
  });

  it('los enlaces http(s) son clicables y seguros; el HTML se queda como texto', async () => {
    svc.getGroupMessages.mockResolvedValue([msg({ body: 'brief en https://nebu.mx/doc <b>x</b>' })]);
    render(<GroupsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    const link = await screen.findByText('https://nebu.mx/doc');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(document.querySelector('b')).toBeNull();
  });

  it('el grupo de proyecto tiene botón de Transcripts que abre el panel; el grupo del equipo no lo tiene', async () => {
    await openChat();
    expect(screen.queryByText('Kickoff')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Transcripts' }));
    expect(await screen.findByText('Kickoff')).toBeTruthy();
    expect(svc.getTranscripts).toHaveBeenCalledWith('g1');
    fireEvent.click(screen.getByRole('button', { name: 'Transcripts' }));
    await waitFor(() => expect(screen.queryByText('Kickoff')).toBeNull());
  });

  it('un grupo del equipo (General) no muestra el botón de Transcripts', async () => {
    svc.getMyGroups.mockResolvedValue([{ id: 'g0', name: 'General', kind: 'team', deal_id: null, created_by: 'me', created_at: '2026-11-02T09:00:00Z' }]);
    render(<GroupsPage />);
    fireEvent.click(await screen.findByText('General'));
    await screen.findByText(/Deal ganado/);
    expect(screen.queryByRole('button', { name: 'Transcripts' })).toBeNull();
  });

  it('el encabezado dice «Gente activa N» (sólo los de ESTE grupo conectados) y «Miembros» abre la lista con sus puntos de color', async () => {
    svc.getOfficeNow.mockResolvedValue([{ user_id: 'fin', name: 'Fina' }, { user_id: 'otro', name: 'Ajeno' }]);
    await openChat();
    expect(await screen.findByText('Gente activa 1')).toBeTruthy();
    expect(screen.queryByTestId('members-panel')).toBeNull();
    fireEvent.click(screen.getByText('Miembros (2)'));
    const panel = screen.getByTestId('members-panel');
    expect(panel.textContent).toContain('Fina');
    expect(panel.textContent).toContain('Tú');
    expect(panel.querySelector('[aria-label="activo"]')).not.toBeNull();
    expect(panel.querySelectorAll('[aria-label="ausente"]').length).toBe(1);
  });

  it('si falla saber quién está activo, dice 0 y no rompe el chat', async () => {
    svc.getOfficeNow.mockResolvedValue(null);
    await openChat();
    expect(await screen.findByText('Gente activa 0')).toBeTruthy();
  });

  it('sólo el admin ve «Agregar persona»; el vendedor no', async () => {
    await openChat();
    fireEvent.click(screen.getByText('Miembros (2)'));
    expect(screen.queryByText('Agregar persona')).toBeNull();
  });

  it('el admin agrega a alguien que aún no está: sólo ofrece a los que faltan y lo agrega con su id como autor del alta', async () => {
    auth.role = 'admin';
    await openChat();
    fireEvent.click(screen.getByText('Miembros (2)'));
    fireEvent.click(screen.getByText('Agregar persona'));
    await screen.findByRole('combobox');
    await waitFor(() => expect(optionLabels(screen.getByRole('combobox'))).toEqual(['Elige una persona…', 'Dani']));   // Fina ya está
    pick(screen.getByRole('combobox'), 'dev');
    fireEvent.click(screen.getByText('Agregar'));
    await waitFor(() => expect(svc.addGroupMember).toHaveBeenCalledWith('g1', 'dev', 'me'));
    expect(toast.success).toHaveBeenCalled();
  });
});

describe('GroupsPage: borrar mensajes', () => {
  it('borro un mensaje mío con confirmación y queda como «Mensaje eliminado»; el ajeno no tiene botón', async () => {
    svc.getGroupMessages.mockResolvedValue([msg({ id: 'a', author_id: 'fin', body: 'del otro' }), msg({ id: 'b', author_id: 'me', body: 'mío' })]);
    svc.deleteGroupMessage.mockResolvedValue(true);
    render(<GroupsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    await screen.findByText('mío');
    expect(screen.queryByLabelText(/Eliminar: del otro/)).toBeNull();
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByLabelText(/Eliminar: mío/));
    await waitFor(() => expect(svc.deleteGroupMessage).toHaveBeenCalledWith('b'));
    expect(await screen.findByText('Mensaje eliminado')).toBeTruthy();
    expect(screen.queryByText('mío')).toBeNull();
  });

  it('el admin puede borrar el mensaje de cualquiera', async () => {
    auth.role = 'admin';
    svc.getGroupMessages.mockResolvedValue([msg({ id: 'a', author_id: 'fin', body: 'del otro' })]);
    svc.deleteGroupMessage.mockResolvedValue(true);
    render(<GroupsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    await screen.findByText('del otro');
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByLabelText(/Eliminar: del otro/));
    await waitFor(() => expect(svc.deleteGroupMessage).toHaveBeenCalledWith('a'));
  });

  it('un mensaje que llega ya eliminado (otro lo borró) se ve como eliminado', async () => {
    svc.getGroupMessages.mockResolvedValue([msg({ id: 'a', author_id: 'fin', body: '—', deleted_at: '2026-11-05T10:00:00Z' })]);
    render(<GroupsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    expect(await screen.findByText('Mensaje eliminado')).toBeTruthy();
  });
});

describe('GroupsPage · C6 (anteriores, búsqueda, archivos, menciones)', () => {
  const many = (n: number, fromDay: number) => Array.from({ length: n }, (_, i) => msg({ id: `o${fromDay}-${i}`, body: `viejo ${fromDay}-${i}`, created_at: `2026-10-${String(fromDay).padStart(2, '0')}T10:${String(i).padStart(2, '0')}:00Z` }));

  it('«Ver anteriores» sólo aparece con 200 cargados, trae 50 más, y desaparece al llegar al primero', async () => {
    const first = Array.from({ length: 200 }, (_, i) => msg({ id: `r${i}`, body: `reciente ${i}`, created_at: `2026-11-02T${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00Z` }));
    svc.getGroupMessages.mockResolvedValue(first);
    svc.getOlderGroupMessages.mockResolvedValue([...many(49, 20), first[0]]);       // 49 nuevos + el borde repetido = 50 (<51: ya no hay más)
    render(<GroupsPage />);
    fireEvent.click(await screen.findByText('Sitio Luna'));
    fireEvent.click(await screen.findByText('Ver anteriores'));
    expect(await screen.findByText('viejo 20-0')).toBeTruthy();
    expect(svc.getOlderGroupMessages).toHaveBeenCalledWith('g1', first[0].created_at);
    expect(screen.getAllByText(/^reciente 0$/).length).toBe(1);                      // el borde no se duplica
    await waitFor(() => expect(screen.queryByText('Ver anteriores')).toBeNull());
  });

  it('con menos de 200 mensajes no hay «Ver anteriores»', async () => {
    await openChat();
    expect(screen.queryByText('Ver anteriores')).toBeNull();
  });

  it('buscar: pide al servidor y al elegir un resultado más viejo trae lo de en medio y lo marca', async () => {
    await openChat();
    svc.searchGroupMessages.mockResolvedValue([{ id: 'vieja', author_id: 'fin', body: 'el logo nuevo', created_at: '2026-10-01T10:00:00Z' }]);
    svc.getGroupMessagesBetween.mockResolvedValue([msg({ id: 'vieja', body: 'el logo nuevo', created_at: '2026-10-01T10:00:00Z' })]);
    fireEvent.click(screen.getByLabelText('Buscar en este grupo'));
    fireEvent.change(screen.getAllByLabelText('Buscar en este grupo').find((e) => e.tagName === 'INPUT')!, { target: { value: 'logo' } });
    fireEvent.click(screen.getByText('Buscar'));
    fireEvent.click(await screen.findByText('el logo nuevo'));
    await waitFor(() => expect(svc.getGroupMessagesBetween).toHaveBeenCalledWith('g1', '2026-10-01T10:00:00Z', '2026-11-02T10:00:00Z'));
    expect(svc.searchGroupMessages).toHaveBeenCalledWith('g1', 'logo');
    await waitFor(() => expect(document.getElementById('msg-vieja')?.className).toContain('ring-2'));
  });

  it('adjuntar: sube al almacén y manda el mensaje con el archivo (el nombre hace de texto si no se escribe nada)', async () => {
    await openChat();
    svc.uploadGroupChatFile.mockResolvedValue('g1/1-foto.png');
    const f = new File(['x'], 'foto.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Adjuntar archivo', { selector: 'input' }), { target: { files: [f] } });
    fireEvent.click(screen.getByLabelText('Enviar'));
    await waitFor(() => expect(svc.sendGroupMessage).toHaveBeenCalledWith('g1', 'me', 'foto.png', { mentions: [], file: { path: 'g1/1-foto.png', name: 'foto.png', type: 'image/png' } }));
  });

  it('adjuntar: un archivo de tipo no permitido se rechaza con aviso y no se sube nada', async () => {
    await openChat();
    fireEvent.change(screen.getByLabelText('Adjuntar archivo', { selector: 'input' }), { target: { files: [new File(['x'], 'virus.exe', { type: 'application/x-msdownload' })] } });
    expect(toast.error).toHaveBeenCalledWith('Solo imágenes, PDF o texto de hasta 10 MB.');
    expect(svc.uploadGroupChatFile).not.toHaveBeenCalled();
  });

  it('si la subida falla, el mensaje NO se manda a medias', async () => {
    await openChat();
    svc.uploadGroupChatFile.mockResolvedValue(null);
    fireEvent.change(screen.getByLabelText('Adjuntar archivo', { selector: 'input' }), { target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(screen.getByLabelText('Enviar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(svc.sendGroupMessage).not.toHaveBeenCalled();
  });

  it('mencionar: @ ofrece a los demás miembros, al elegir queda @Nombre y el envío lleva su id; sin mención va el envío de siempre', async () => {
    await openChat();
    const box = screen.getByLabelText('Escribe un mensaje…');
    fireEvent.change(box, { target: { value: 'hola @Fi' } });
    fireEvent.click(await screen.findByText('@Fina'));
    expect((box as HTMLTextAreaElement).value).toBe('hola @Fina ');
    fireEvent.click(screen.getByLabelText('Enviar'));
    await waitFor(() => expect(svc.sendGroupMessage).toHaveBeenCalledWith('g1', 'me', 'hola @Fina', { mentions: ['fin'] }));
    fireEvent.change(box, { target: { value: 'sin mención' } });
    fireEvent.click(screen.getByLabelText('Enviar'));
    await waitFor(() => expect(svc.sendGroupMessage).toHaveBeenLastCalledWith('g1', 'me', 'sin mención'));
  });

  it('una mención que se borró del texto antes de enviar ya no avisa', async () => {
    await openChat();
    const box = screen.getByLabelText('Escribe un mensaje…');
    fireEvent.change(box, { target: { value: '@Fi' } });
    fireEvent.click(await screen.findByText('@Fina'));
    fireEvent.change(box, { target: { value: 'mejor no' } });
    fireEvent.click(screen.getByLabelText('Enviar'));
    await waitFor(() => expect(svc.sendGroupMessage).toHaveBeenCalledWith('g1', 'me', 'mejor no'));
  });
});
