import { describe, it, expect, vi, beforeEach } from 'vitest';
import { pickDate } from '@/test/pickDate';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getTranscripts: vi.fn(), createTranscript: vi.fn(), updateTranscript: vi.fn(), deleteTranscript: vi.fn(), getTranscriptFileUrl: vi.fn(), getGroupPeople: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));

import { TranscriptsPanel } from './TranscriptsPanel';

const tr = (o: object = {}) => ({ id: 't1', group_id: 'g1', title: 'Kickoff', call_date: '2026-11-01', body: 'Hablamos del alcance', file_path: null, file_name: null, shared_with_client: false, uploaded_by: 'dev1', created_at: '2026-11-01T10:00:00Z', ...o });
const team = (o: object = {}) => render(<TranscriptsPanel groupId="g1" userId="me" isAdmin={false} isClient={false} lang="es" {...o} />);

beforeEach(() => {
  vi.clearAllMocks();
  svc.getTranscripts.mockResolvedValue([tr(), tr({ id: 't2', title: 'Mía', uploaded_by: 'me', shared_with_client: true, file_path: 'g1/a.pdf', file_name: 'a.pdf' })]);
  svc.getGroupPeople.mockResolvedValue([{ profile_id: 'dev1', full_name: 'Dani', email: null, role: 'dev' }]);
  svc.createTranscript.mockResolvedValue(true);
  svc.updateTranscript.mockResolvedValue(true);
  svc.deleteTranscript.mockResolvedValue(true);
  svc.getTranscriptFileUrl.mockResolvedValue('https://signed/a.pdf');
});

describe('TranscriptsPanel', () => {
  it('el equipo ve título, fecha y quién lo subió (con nombre; «Tú» para lo suyo) y qué está compartido', async () => {
    team();
    expect(await screen.findByText(/Dani/)).toBeTruthy();
    expect(screen.getByText(/Tú · compartido con el cliente/)).toBeTruthy();
  });

  it('el cliente ve «Equipo» en vez del nombre y no ve la marca de compartido ni el casillero de compartir', async () => {
    team({ isClient: true });
    expect(await screen.findByText(/Equipo/)).toBeTruthy();
    expect(screen.queryByText(/compartido con el cliente/)).toBeNull();
    expect(svc.getGroupPeople).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Agregar transcript'));
    expect(screen.queryByLabelText('Compartir con el cliente')).toBeNull();
  });

  it('Leer muestra el texto completo y Ocultar lo esconde', async () => {
    team();
    fireEvent.click((await screen.findAllByText('Leer'))[0]);
    expect(screen.getByText('Hablamos del alcance')).toBeTruthy();
    fireEvent.click(screen.getByText('Ocultar'));
    expect(screen.queryByText('Hablamos del alcance')).toBeNull();
  });

  it('solo se edita y borra lo propio; el admin todo', async () => {
    team();
    await screen.findByText('Mía');
    expect(screen.getAllByText('Borrar')).toHaveLength(1);
    expect(screen.getAllByText('Editar')).toHaveLength(1);
  });

  it('el admin ve Editar y Borrar en todos', async () => {
    team({ isAdmin: true });
    await screen.findByText('Mía');
    expect(screen.getAllByText('Borrar')).toHaveLength(2);
  });

  it('agregar: pide título y texto o archivo; manda título, fecha, texto y compartir; limpia y recarga', async () => {
    team();
    await screen.findByText('Mía');
    fireEvent.click(screen.getByText('Agregar transcript'));
    const save = screen.getByText('Guardar') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Título de la llamada'), { target: { value: 'Revisión' } });
    fireEvent.click(save);
    expect(svc.createTranscript).not.toHaveBeenCalled();                  // sin texto ni archivo
    expect(toast.error).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Pega aquí el transcript/), { target: { value: '  Se acordó X  ' } });
    fireEvent.click(screen.getByLabelText('Compartir con el cliente'));
    pickDate(screen.getByLabelText('Fecha de la llamada'), '2026-11-02');
    fireEvent.click(save);
    await waitFor(() => expect(svc.createTranscript).toHaveBeenCalledWith('g1', 'me', { title: 'Revisión', call_date: '2026-11-02', body: 'Se acordó X', shared: true }, null));
    await waitFor(() => expect(svc.getTranscripts).toHaveBeenCalledTimes(2));
  });

  it('un archivo de tipo no permitido se rechaza; uno .vtt sin tipo se acepta por su extensión', async () => {
    team();
    await screen.findByText('Mía');
    fireEvent.click(screen.getByText('Agregar transcript'));
    const input = screen.getByLabelText('Elegir archivo');
    fireEvent.change(input, { target: { files: [new File(['x'], 'foto.png', { type: 'image/png' })] } });
    expect(toast.error).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Título de la llamada'), { target: { value: 'Con subtítulos' } });
    fireEvent.change(input, { target: { files: [new File(['WEBVTT'], 'llamada.vtt', { type: '' })] } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.createTranscript).toHaveBeenCalled());
    expect(svc.createTranscript.mock.calls[0][2]).toMatchObject({ title: 'Con subtítulos', body: null });
    expect(svc.createTranscript.mock.calls[0][3]).toMatchObject({ mime: 'text/vtt' });
  });

  it('editar carga lo existente y guarda con updateTranscript, sin crear otro; no muestra el selector de archivo', async () => {
    team();
    fireEvent.click(await screen.findByText('Editar'));
    const title = screen.getByLabelText('Título de la llamada') as HTMLInputElement;
    expect(title.value).toBe('Mía');
    expect(screen.queryByLabelText(/Archivo \(PDF/)).toBeNull();
    fireEvent.change(title, { target: { value: 'Mía v2' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.updateTranscript).toHaveBeenCalledWith('t2', { title: 'Mía v2', call_date: '2026-11-01', body: 'Hablamos del alcance', shared: true }));
    expect(svc.createTranscript).not.toHaveBeenCalled();
  });

  it('si falla guardar avisa y NO cierra el formulario ni borra el texto', async () => {
    svc.createTranscript.mockResolvedValue(false);
    team();
    await screen.findByText('Mía');
    fireEvent.click(screen.getByText('Agregar transcript'));
    const box = screen.getByLabelText(/Pega aquí el transcript/) as HTMLTextAreaElement;
    fireEvent.change(screen.getByLabelText('Título de la llamada'), { target: { value: 'X' } });
    fireEvent.change(box, { target: { value: 'No pierdas esto' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(box.value).toBe('No pierdas esto');
  });

  it('borrar llama a deleteTranscript con el registro; abrir archivo pide la dirección firmada', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    team();
    await screen.findByText('Mía');
    fireEvent.click(screen.getByText(/Abrir archivo/));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://signed/a.pdf', '_blank', 'noopener,noreferrer'));
    fireEvent.click(screen.getByText('Borrar'));
    await waitFor(() => expect(svc.deleteTranscript).toHaveBeenCalledWith(expect.objectContaining({ id: 't2' })));
    open.mockRestore();
  });

  it('si no carga muestra el aviso; sin transcripts lo dice', async () => {
    svc.getTranscripts.mockResolvedValue(null);
    const { unmount } = team();
    expect(await screen.findByText('No se pudieron cargar los transcripts.')).toBeTruthy();
    unmount();
    svc.getTranscripts.mockResolvedValue([]);
    team();
    expect(await screen.findByText('Aún no hay transcripts.')).toBeTruthy();
  });
});
