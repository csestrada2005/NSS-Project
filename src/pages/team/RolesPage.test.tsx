import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ getTeam: vi.fn(), grantRole: vi.fn() }));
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
});

describe('RolesPage', () => {
  it('uno mismo y los correos que no son Nebu no tienen selector; se ve qué rol pidió quien lo pidió', async () => {
    render(<RolesPage />);
    expect(await screen.findByText('Tú')).toBeTruthy();
    expect(screen.getByText('Necesita correo @nebustudio.com')).toBeTruthy();
    expect(screen.getByText(/Pidió: Vendedor/)).toBeTruthy();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
  });

  it('elegir un rol pide confirmar y sólo entonces llama al servidor; el panel se recarga', async () => {
    render(<RolesPage />);
    const select = await screen.findByRole('combobox');
    fireEvent.change(select, { target: { value: 'marketing' } });
    expect(admin.grantRole).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Confirmar'));
    await waitFor(() => expect(admin.grantRole).toHaveBeenCalledWith('ana', 'marketing'));
    expect(toast.success).toHaveBeenCalledWith('Rol actualizado.');
    expect(admin.getTeam).toHaveBeenCalledTimes(2);
  });

  it('admin y socio muestran una advertencia roja antes de confirmar; cancelar no llama al servidor', async () => {
    render(<RolesPage />);
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'admin' } });
    expect(screen.getByText(/ve y puede cambiar TODO/)).toBeTruthy();
    fireEvent.click(screen.getByText('Cancelar'));
    expect(screen.queryByText(/ve y puede cambiar TODO/)).toBeNull();
    expect(admin.grantRole).not.toHaveBeenCalled();
  });

  it('si el servidor rechaza, se muestra su mensaje y no se recarga como si hubiera pasado', async () => {
    admin.grantRole.mockRejectedValue(new Error('User already has that role'));
    render(<RolesPage />);
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'dev' } });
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
