import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getTasksPage: vi.fn(), TASKS_PAGE_SIZE: 25, createTask: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn() }));
const admin = vi.hoisted(() => ({ getTeam: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'vendedor' }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, profile: { role: auth.role } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import TasksPage from './TasksPage';

const task = (o: object) => ({ id: 't1', title: 'Llamar a Luna', detail: null, created_by: 'me', assigned_to: 'me', status: 'pendiente', due_date: null, created_at: '2026-11-01T00:00:00Z', done_at: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'vendedor';
  svc.getTasksPage.mockResolvedValue({ rows: [task({})], total: 1 });
  svc.createTask.mockResolvedValue(true);
  svc.updateTask.mockResolvedValue(true);
  svc.deleteTask.mockResolvedValue(true);
  admin.getTeam.mockResolvedValue([{ id: 'me', full_name: 'Yo', email: 'yo@nebustudio.com', role: 'admin' }, { id: 'mk', full_name: 'Marta', email: 'm@nebustudio.com', role: 'marketing' }]);
});

describe('TasksPage (vendedor)', () => {
  it('pide sólo sus tareas, no ofrece asignar a otros ni la pestaña «Todos»', async () => {
    render(<TasksPage />);
    expect(await screen.findByText('Llamar a Luna')).toBeTruthy();
    expect(svc.getTasksPage).toHaveBeenCalledWith({ page: 1, search: "", assignedTo: "me" });
    expect(screen.queryByText('Todos')).toBeNull();
    expect(screen.queryByText('Asignar a')).toBeNull();
  });

  it('anotar una tarea sin título no llega a la base; con título se crea asignada a uno mismo', async () => {
    render(<TasksPage />);
    await screen.findByText('Llamar a Luna');
    fireEvent.click(screen.getByText('Agregar tarea'));
    expect(svc.createTask).not.toHaveBeenCalled();
    expect(screen.getByText('Escribe qué hay que hacer.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('¿Qué hay que hacer?'), { target: { value: 'Mandar propuesta' } });
    fireEvent.click(screen.getByText('Agregar tarea'));
    await waitFor(() => expect(svc.createTask).toHaveBeenCalledWith({ title: 'Mandar propuesta', detail: null, due_date: null, assigned_to: 'me', created_by: 'me' }));
  });

  it('marcar como hecha cambia el estado en pantalla y lo guarda con su fecha; si falla avisa y recarga', async () => {
    render(<TasksPage />);
    await screen.findByText('Llamar a Luna');
    fireEvent.click(screen.getByText('Hecha'));
    await waitFor(() => expect(svc.updateTask).toHaveBeenCalledWith('t1', { status: 'hecha', done_at: expect.any(String) }));
    svc.updateTask.mockResolvedValue(false);
    fireEvent.click(screen.getByText('En curso'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(svc.getTasksPage.mock.calls.length).toBeGreaterThan(1);
  });

  it('una tarea que mandó un admin dice quién la mandó y no se puede borrar', async () => {
    svc.getTasksPage.mockResolvedValue({ rows: [task({ created_by: "admin-id", title: "Del admin" })], total: 1 });
    render(<TasksPage />);
    expect(await screen.findByText('Enviada por un admin')).toBeTruthy();
    expect(screen.queryByLabelText('Borrar')).toBeNull();
  });
});

describe('TasksPage: páginas y búsqueda en el servidor', () => {
  it('pasa de página y la búsqueda pide al servidor (con espera) desde la página 1', async () => {
    svc.getTasksPage.mockResolvedValue({ rows: [task({})], total: 60 });
    render(<TasksPage />);
    expect(await screen.findByText('Página 1 de 3')).toBeTruthy();
    fireEvent.click(screen.getByText('Siguiente'));
    await waitFor(() => expect(svc.getTasksPage).toHaveBeenCalledWith({ page: 2, search: '', assignedTo: 'me' }));
    fireEvent.change(screen.getByLabelText('Buscar por título o detalle'), { target: { value: 'carrusel' } });
    await waitFor(() => expect(svc.getTasksPage).toHaveBeenCalledWith({ page: 1, search: 'carrusel', assignedTo: 'me' }));
  });
});

describe('TasksPage (admin)', () => {
  it('ve todas, puede asignar a cualquiera del equipo y la tarea sale con su nombre en «Todos»', async () => {
    auth.role = 'admin';
    const t2 = task({ id: 't2', title: 'Subir carrusel', assigned_to: 'mk', created_by: 'me' });
    svc.getTasksPage.mockImplementation(async ({ assignedTo }: { assignedTo?: string }) => ({ rows: assignedTo ? [task({})] : [task({}), t2], total: 2 }));
    render(<TasksPage />);
    await screen.findByText('Llamar a Luna');
    expect(svc.getTasksPage).toHaveBeenCalledWith({ page: 1, search: "", assignedTo: "me" });
    expect(screen.queryByText('Subir carrusel')).toBeNull();   // «Mis pendientes» sólo muestra las suyas
    fireEvent.click(screen.getByText('Todos'));
    await screen.findByText("Subir carrusel");
    expect(screen.getByText('Marta', { selector: 'span' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('¿Qué hay que hacer?'), { target: { value: 'Revisar métricas' } });
    pick(screen.getByLabelText('Asignar a'), 'mk');
    fireEvent.click(screen.getByText('Agregar tarea'));
    await waitFor(() => expect(svc.createTask).toHaveBeenCalledWith(expect.objectContaining({ title: 'Revisar métricas', assigned_to: 'mk', created_by: 'me' })));
  });
});
