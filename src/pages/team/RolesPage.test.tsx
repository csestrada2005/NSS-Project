import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ getTeam: vi.fn(), grantRole: vi.fn(), deleteUser: vi.fn(), decideRole: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import RolesPage from './RolesPage';

const u = (o: object) => ({ id: 'u', full_name: null, email: 'ana@nebustudio.com', role: null, pending_role: null, last_seen: null, avatar_url: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  admin.getTeam.mockResolvedValue([
    u({ id: 'me', email: 'yo@nebustudio.com', role: 'admin', full_name: 'Yo' }),
    u({ id: 'ana', email: 'ana@nebustudio.com', role: null, pending_role: 'vendedor', full_name: 'Ana' }),
    u({ id: 'ext', email: 'ext@gmail.com', role: null, full_name: 'Externo' }),
  ]);
  admin.grantRole.mockResolvedValue(undefined);
  admin.deleteUser.mockResolvedValue(undefined);
});

describe('RolesPage', () => {
  it('uno mismo no tiene selector; por ahora cualquier correo sí (dominio sin exigir); se ve qué rol pidió quien lo pidió', async () => {
    render(<RolesPage />);
    expect(await screen.findByText('Tú')).toBeTruthy();
    expect(screen.queryByText('Necesita correo @nebustudio.com')).toBeNull();
    expect(screen.getByText(/Pidió: Vendedor/)).toBeTruthy();
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
  });

  it('elegir un rol pide confirmar y sólo entonces llama al servidor; el panel se recarga', async () => {
    render(<RolesPage />);
    const select = (await screen.findAllByRole('combobox'))[0];
    pick(select, 'marketing');
    expect(admin.grantRole).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Confirmar'));
    await waitFor(() => expect(admin.grantRole).toHaveBeenCalledWith('ana', 'marketing'));
    expect(toast.success).toHaveBeenCalledWith('Rol actualizado.');
    expect(admin.getTeam).toHaveBeenCalledTimes(2);
  });

  it('admin y socio muestran una advertencia roja antes de confirmar; cancelar no llama al servidor', async () => {
    render(<RolesPage />);
    pick((await screen.findAllByRole('combobox'))[0], 'admin');
    expect(screen.getByText(/ve y puede cambiar TODO/)).toBeTruthy();
    fireEvent.click(screen.getByText('Cancelar'));
    expect(screen.queryByText(/ve y puede cambiar TODO/)).toBeNull();
    expect(admin.grantRole).not.toHaveBeenCalled();
  });

  it('si el servidor rechaza, se muestra su mensaje y no se recarga como si hubiera pasado', async () => {
    admin.grantRole.mockRejectedValue(new Error('User already has that role'));
    render(<RolesPage />);
    pick((await screen.findAllByRole('combobox'))[0], 'dev');
    fireEvent.click(screen.getByText('Confirmar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('User already has that role'));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('RolesPage: quitar acceso', () => {
  it('«Quitar acceso» pide confirmar con su advertencia; no aparece en tu propia fila; al confirmar llama al servidor', async () => {
    admin.getTeam.mockResolvedValue([
      u({ id: 'me', email: 'yo@nebustudio.com', role: 'admin', full_name: 'Yo' }),
      u({ id: 'v1', email: 'v1@nebustudio.com', role: 'vendedor', full_name: 'Vera' }),
    ]);
    admin.revokeRole = vi.fn().mockResolvedValue(undefined);
    render(<RolesPage />);
    await screen.findByText('Vera');
    expect(screen.getAllByText('Quitar acceso')).toHaveLength(1);       // sólo la de Vera
    fireEvent.click(screen.getByText('Quitar acceso'));
    expect(screen.getByText(/se quedan a su nombre hasta que los reasignes/)).toBeTruthy();
    expect(admin.revokeRole).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Confirmar'));
    await waitFor(() => expect(admin.revokeRole).toHaveBeenCalledWith('v1'));
    expect(toast.success).toHaveBeenCalledWith('Acceso quitado.');
  });
});

describe('RolesPage: eliminar personas', () => {
  it('no se ofrece eliminarse a uno mismo; para los demás pide confirmar antes de llamar al servidor y recarga', async () => {
    render(<RolesPage />);
    await screen.findByText('Tú');
    expect(screen.getAllByText('Eliminar persona')).toHaveLength(2);           // Ana y Externo, no «Yo»
    fireEvent.click(screen.getAllByText('Eliminar persona')[0]);
    expect(screen.getByText(/no se puede deshacer/)).toBeTruthy();
    expect(admin.deleteUser).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText('Confirmar').at(-1)!);   // el último: el de eliminar (el primero aprueba el rol pedido)
    await waitFor(() => expect(admin.deleteUser).toHaveBeenCalledWith('ana'));
    expect(toast.success).toHaveBeenCalledWith('Persona eliminada.');
    expect(admin.getTeam).toHaveBeenCalledTimes(2);
  });

  it('cancelar no elimina', async () => {
    render(<RolesPage />);
    fireEvent.click((await screen.findAllByText('Eliminar persona'))[0]);
    fireEvent.click(screen.getByText('Cancelar'));
    expect(admin.deleteUser).not.toHaveBeenCalled();
    expect(screen.queryByText(/no se puede deshacer/)).toBeNull();
  });

  it('si tiene historial, el aviso se lee en español y explica qué hacer; no se recarga', async () => {
    admin.deleteUser.mockRejectedValue(Object.assign(new Error('User has history in the CRM'), { code: 'has_activity' }));
    render(<RolesPage />);
    fireEvent.click((await screen.findAllByText('Eliminar persona'))[0]);
    fireEvent.click(screen.getAllByText('Confirmar').at(-1)!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Quítale el acceso')));
    expect(toast.success).not.toHaveBeenCalled();
    expect(admin.getTeam).toHaveBeenCalledTimes(1);
  });
});

describe('RolesPage: solicitudes pendientes (antes en Aprobaciones)', () => {
  beforeEach(() => { admin.decideRole.mockResolvedValue(undefined); });

  it('quien pidió rol aparece arriba, con el rol pedido ya puesto y «Confirmar» al lado', async () => {
    render(<RolesPage />);
    expect(await screen.findByText('Solicitudes pendientes (1)')).toBeTruthy();
    const combo = screen.getAllByRole('combobox')[0];
    expect(combo.textContent).toContain('Vendedor');                    // lo que pidió Ana, sin tocar nada
    expect(screen.getByText('Confirmar')).toBeTruthy();
    fireEvent.click(screen.getByText('Confirmar'));
    await waitFor(() => expect(admin.grantRole).toHaveBeenCalledWith('ana', 'vendedor'));
  });

  it('«Rechazar» manda la decisión al servidor y recarga', async () => {
    render(<RolesPage />);
    fireEvent.click(await screen.findByText('Rechazar'));
    await waitFor(() => expect(admin.decideRole).toHaveBeenCalledWith('ana', 'reject'));
    expect(toast.success).toHaveBeenCalledWith('Solicitud rechazada.');
  });

  it('quien no pidió nada no trae rol puesto ni «Rechazar»', async () => {
    admin.getTeam.mockResolvedValue([u({ id: 'me', email: 'yo@x.com', role: 'admin' }), u({ id: 'ext', email: 'ext@gmail.com', role: null, full_name: 'Externo' })]);
    render(<RolesPage />);
    await screen.findByText('Externo');
    expect(screen.queryByText('Rechazar')).toBeNull();
    expect(screen.queryByText(/Solicitudes pendientes/)).toBeNull();
  });
});
