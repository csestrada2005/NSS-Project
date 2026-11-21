import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ reassign: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('sonner', () => ({ toast }));

import ReassignControl from './ReassignControl';

const team = [
  { id: 'v1', full_name: 'Vera', email: 'v1@nebustudio.com', role: 'vendedor', pending_role: null, last_seen: null, avatar_url: null },
  { id: 'v2', full_name: 'Raúl', email: 'v2@nebustudio.com', role: 'vendedor', pending_role: null, last_seen: null, avatar_url: null },
  { id: 'mk', full_name: 'Marta', email: 'm@nebustudio.com', role: 'marketing', pending_role: null, last_seen: null, avatar_url: null },
];
const setup = (owner: string | null = 'v1') => render(<ReassignControl kind="lead" id="l1" currentOwnerId={owner} team={team} lang="es" onDone={onDone} />);
const onDone = vi.fn();

beforeEach(() => { vi.clearAllMocks(); admin.reassign.mockResolvedValue(undefined); });

describe('ReassignControl', () => {
  it('muestra el dueño por nombre; «En el Pool» si no tiene; ofrece sólo vendedores/admins distintos del dueño actual', () => {
    setup();
    expect(screen.getByText('Vera')).toBeTruthy();
    fireEvent.click(screen.getByText('Reasignar'));
    const options = optionLabels(screen.getByRole('combobox'));
    expect(options).toEqual(['Elige un vendedor…', 'Raúl']);     // ni Vera (ya es suya) ni Marta (marketing)
  });

  it('un lead del Pool dice «Asignar a…»', () => {
    setup(null);
    expect(screen.getByText('En el Pool')).toBeTruthy();
    expect(screen.getByText('Asignar a…')).toBeTruthy();
  });

  it('elegir y confirmar llama al servidor con tipo, id y destinatario, avisa y recarga', async () => {
    setup();
    fireEvent.click(screen.getByText('Reasignar'));
    pick(screen.getByRole('combobox'), 'v2');
    expect(admin.reassign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Confirmar'));
    await waitFor(() => expect(admin.reassign).toHaveBeenCalledWith('lead', 'l1', 'v2', ''));      // sin motivo escrito: cadena vacía (el servidor lo guarda como nulo)
    expect(toast.success).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  it('si el servidor rechaza, muestra su mensaje y no recarga', async () => {
    admin.reassign.mockRejectedValue(new Error('Already assigned to that person'));
    setup();
    fireEvent.click(screen.getByText('Reasignar'));
    pick(screen.getByRole('combobox'), 'v2');
    fireEvent.click(screen.getByText('Confirmar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Already assigned to that person'));
    expect(onDone).not.toHaveBeenCalled();
  });
});
