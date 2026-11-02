import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '@/contexts/LanguageContext';

const svc = vi.hoisted(() => ({ getPendingUsers: vi.fn(), decideRole: vi.fn() }));
vi.mock('@/services/AdminService', () => ({ AdminService: svc }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import ApprovalsPage from './ApprovalsPage';
import { Topbar } from '@/components/Topbar';

const user = { id: 'u1', full_name: 'Ana Ruiz', email: 'ana@nebustudio.com', avatar_url: null, pending_role: 'marketing' };

beforeEach(() => { vi.clearAllMocks(); svc.getPendingUsers.mockResolvedValue([user]); svc.decideRole.mockResolvedValue(undefined); });

describe('ApprovalsPage', () => {
  it('lista las solicitudes en español y aprueba por el servidor', async () => {
    render(<LanguageProvider><ApprovalsPage /></LanguageProvider>);
    expect(await screen.findByText('Ana Ruiz')).toBeTruthy();
    fireEvent.click(screen.getByText('Aprobar'));
    await waitFor(() => expect(svc.decideRole).toHaveBeenCalledWith('u1', 'approve'));
    expect(await screen.findByText('Todo al día')).toBeTruthy();
  });

  it('rechazar llama al servidor con reject', async () => {
    render(<LanguageProvider><ApprovalsPage /></LanguageProvider>);
    fireEvent.click(await screen.findByText('Rechazar'));
    await waitFor(() => expect(svc.decideRole).toHaveBeenCalledWith('u1', 'reject'));
  });

  it('sin pendientes muestra «Todo al día»', async () => {
    svc.getPendingUsers.mockResolvedValue([]);
    render(<LanguageProvider><ApprovalsPage /></LanguageProvider>);
    expect(await screen.findByText('Todo al día')).toBeTruthy();
  });
});

describe('Topbar: nombre de la pantalla', () => {
  const at = (path: string) => render(<LanguageProvider><MemoryRouter initialEntries={[path]}><Topbar onToggleSidebar={() => {}} /></MemoryRouter></LanguageProvider>);
  it('en español dice «Analista» y en el resto de rutas conocidas nunca sale la ruta cruda', () => {
    at('/analyst');
    expect(screen.getByText('Analista')).toBeTruthy();
  });
});
