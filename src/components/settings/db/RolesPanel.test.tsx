import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RolesPanel } from './RolesPanel';
import { platformService } from '../../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';

// Pestaña "Roles" (2026-10-14). Forma real de Fisio Norte 9ff6c2da.
const READY = {
  status: 'ready' as const,
  roles: ['admin', 'patient'],
  users: [{ id: 'u0', email: 'dueno@x.com', createdAt: 't', roles: ['admin'] }],
  fichas: [{ table: 'clientes', linkColumn: 'user_id', profile: false, ask: [], needs: ['name' as const] }],
};

describe('RolesPanel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sin roles explica que primero se aplica la migración de cuentas o se pide el panel', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'getProjectRoles').mockResolvedValue({ status: 'no-roles' });
    render(<RolesPanel projectId="p" />);
    expect(await screen.findByText(/aplica primero la migración de cuentas/)).toBeInTheDocument();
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
});
