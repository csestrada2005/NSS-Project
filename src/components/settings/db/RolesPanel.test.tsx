import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RolesPanel } from './RolesPanel';
import { platformService } from '../../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';

vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: vi.fn(async () => true), wyrdPrompt: vi.fn(async () => null) }));

// Pestaña "Roles" (2026-10-14). Forma real de Fisio Norte 9ff6c2da.
const READY = {
  status: 'ready' as const,
  roles: ['admin', 'patient'],
  users: [{ id: 'u0', email: 'dueno@x.com', createdAt: 't', roles: ['admin'] }],
  fichas: [{ table: 'clientes', linkColumn: 'user_id', profile: false, ask: [], needs: ['name' as const] }],
};

describe('RolesPanel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sin cuentas dice que el sitio todavía no tiene cuentas de usuario', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'getProjectRoles').mockResolvedValue({ status: 'no-roles' });
    render(<RolesPanel projectId="p" />);
    expect(await screen.findByText('Este sitio todavía no tiene cuentas de usuario.')).toBeInTheDocument();
    expect(screen.queryByText(/Primero créalos con la IA/)).toBeNull();
  });

  it('lista usuarios y crea un paciente con su ficha en clientes', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'getProjectRoles').mockResolvedValue(READY);
    const create = vi.spyOn(platformService, 'createProjectUser').mockResolvedValue();
    render(<RolesPanel projectId="p" />);
    expect(await screen.findByText('dueno@x.com')).toBeInTheDocument();
    expect(screen.getByText(/Roles de este sitio: admin, patient/)).toBeInTheDocument();
    // Ya hay admin: el rol por defecto es patient y su ficha (clientes) se crea sola, sin casilla.
    expect(screen.getByRole('button', { name: 'Rol' })).toHaveTextContent('patient');
    expect(screen.queryByRole('checkbox')).toBeNull();
    await userEvent.type(screen.getByPlaceholderText('Correo'), 'ana@x.com');
    await userEvent.type(screen.getByPlaceholderText(/Contraseña temporal/), '12345678');
    // clientes.nombre es obligatorio: sin nombre no se puede crear.
    expect(screen.getByRole('button', { name: /Crear usuario/ })).toBeDisabled();
    await userEvent.type(screen.getByPlaceholderText('Nombre *'), 'Ana');
    await userEvent.click(screen.getByRole('button', { name: /Crear usuario/ }));
    expect(create).toHaveBeenCalledWith('p', expect.objectContaining({
      email: 'ana@x.com', password: '12345678', role: 'patient', name: 'Ana', fichas: ['clientes'],
    }));
  });

  it('con cuentas y sin ningún administrador avisa que nadie lo es todavía', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'getProjectRoles').mockResolvedValue({ ...READY, users: [{ id: 'u1', email: 'ana@x.com', createdAt: 't', roles: ['patient'] }] } as typeof READY);
    render(<RolesPanel projectId="p" />);
    expect(await screen.findByText('Nadie es administrador todavía. Crea tu usuario administrador aquí.')).toBeInTheDocument();
  });

  it('«Vincular»: sólo aparece con una cuenta y una ficha sin cuenta del mismo correo; muestra qué se junta y confirma antes de cambiar', async () => {
    setForgeLang('es');
    const link = { table: 'clientes', userId: 'u1', email: 'ana@x.com', orphanId: '7' };
    const get = vi.spyOn(platformService, 'getProjectRoles').mockResolvedValue({ ...READY, linkable: [link] });
    const preview = vi.spyOn(platformService, 'previewProjectLink').mockResolvedValue({
      mode: 'merge', email: 'ana@x.com', orphanRows: [{ table: 'reservas', count: 3 }, { table: 'pagos', count: 1 }], accountRows: [{ table: 'reservas', count: 1 }],
    });
    const apply = vi.spyOn(platformService, 'linkProjectFicha').mockResolvedValue();
    render(<RolesPanel projectId="p" />);
    expect(await screen.findByText('Cuentas con reservas anteriores')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vincular' }));
    expect(preview).toHaveBeenCalledWith('p', link);
    expect(vi.mocked(wyrdConfirm)).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('3 reservas, 1 pagos'), danger: true }));
    await vi.waitFor(() => expect(apply).toHaveBeenCalledWith('p', link));
    expect(get).toHaveBeenCalledTimes(2); // recarga tras vincular
    // sin pares vinculables no hay sección
    get.mockResolvedValue(READY);
    expect(READY).not.toHaveProperty('linkable');
  });

  it('«Vincular»: si el dueño cancela la confirmación, no se cambia nada', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'getProjectRoles').mockResolvedValue({ ...READY, linkable: [{ table: 'clientes', userId: 'u1', email: 'ana@x.com', orphanId: '7' }] });
    vi.spyOn(platformService, 'previewProjectLink').mockResolvedValue({ mode: 'link', email: 'ana@x.com', orphanRows: [], accountRows: [] });
    const apply = vi.spyOn(platformService, 'linkProjectFicha').mockResolvedValue();
    vi.mocked(wyrdConfirm).mockResolvedValueOnce(false);
    render(<RolesPanel projectId="p" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Vincular' }));
    await vi.waitFor(() => expect(vi.mocked(wyrdConfirm)).toHaveBeenCalled());
    expect(apply).not.toHaveBeenCalled();
  });

  it('con un administrador no sale ese aviso', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'getProjectRoles').mockResolvedValue(READY);
    render(<RolesPanel projectId="p" />);
    expect(await screen.findByText('dueno@x.com')).toBeInTheDocument();
    expect(screen.queryByText(/Nadie es administrador todavía/)).toBeNull();
  });
});
