import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ inviteClient: vi.fn() }));
const svc = vi.hoisted(() => ({ getInvitableProjects: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));

import InviteClient from './InviteClient';

beforeEach(() => {
  vi.clearAllMocks();
  svc.getInvitableProjects.mockResolvedValue([{ id: 'p1', title: 'Sitio Luna' }]);
  admin.inviteClient.mockResolvedValue(undefined);
});

const openForm = async () => { render(<InviteClient lang="es" />); fireEvent.click(screen.getByText('Invitar cliente')); await waitFor(() => expect((screen.getByLabelText('Proyecto') as HTMLButtonElement).disabled).toBe(false)); };

describe('InviteClient', () => {
  it('envía correo, nombre y proyecto elegido al servidor y avisa', async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText('Correo del cliente'), { target: { value: 'cli@gmail.com' } });
    fireEvent.change(screen.getByLabelText('Nombre (opcional)'), { target: { value: 'Cli' } });
    pick(screen.getByLabelText('Proyecto'), 'p1');
    fireEvent.click(screen.getByText('Enviar invitación'));
    await waitFor(() => expect(admin.inviteClient).toHaveBeenCalledWith({ email: 'cli@gmail.com', fullName: 'Cli', projectId: 'p1' }));
    expect(toast.success).toHaveBeenCalledWith('Invitación enviada.');
  });

  it('un correo inválido no llega al servidor', async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText('Correo del cliente'), { target: { value: 'no-es-correo' } });
    pick(screen.getByLabelText('Proyecto'), 'p1');
    fireEvent.click(screen.getByText('Enviar invitación'));
    expect(admin.inviteClient).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Escribe un correo válido.');
  });

  it('si el servidor no está configurado o rechaza, muestra SU mensaje (ej. correo no configurado)', async () => {
    admin.inviteClient.mockRejectedValue(new Error('Invite email is not configured'));
    await openForm();
    fireEvent.change(screen.getByLabelText('Correo del cliente'), { target: { value: 'cli@gmail.com' } });
    pick(screen.getByLabelText('Proyecto'), 'p1');
    fireEvent.click(screen.getByText('Enviar invitación'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Invite email is not configured'));
  });

  it('sin proyectos libres avisa que primero hay que crear uno', async () => {
    svc.getInvitableProjects.mockResolvedValue([]);
    render(<InviteClient lang="es" />);
    fireEvent.click(screen.getByText('Invitar cliente'));
    expect(await screen.findByText(/No hay proyectos sin cliente/)).toBeTruthy();
  });
});
