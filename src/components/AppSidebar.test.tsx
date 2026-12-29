import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const authMock = vi.hoisted(() => ({
  value: {
    user: { id: 'a' },
    profile: { role: 'admin', full_name: 'Ana' },
    isAdmin: true,
    isCliente: false,
    signOut: vi.fn(),
  },
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ pathname: '/' }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => authMock.value }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({ unreadCount: 0 }) }), { virtual: true });
vi.mock('@/hooks/useGroupUnread', () => ({ useGroupUnread: () => ({ total: 0 }) }), { virtual: true });
vi.mock('@/services/AdminService', () => ({ AdminService: { getPendingUsers: vi.fn().mockResolvedValue([]) } }));

import AppSidebar from './AppSidebar';

beforeEach(() => {
  authMock.value = {
    user: { id: 'a' },
    profile: { role: 'admin', full_name: 'Ana' },
    isAdmin: true,
    isCliente: false,
    signOut: vi.fn(),
  };
});

describe('AppSidebar', () => {
  it('para el equipo agrupa los paneles por área lógica, muestra la marca Nebu. Studio y deja Ajustes hasta abajo', () => {
    render(<AppSidebar open onClose={() => {}} />);
    expect(screen.getByLabelText('Nebu Studio')).toBeTruthy();
    for (const heading of ['General', 'Comercial', 'Operación', 'Administración']) {
      expect(screen.getByText(heading)).toBeTruthy();
    }
    const labels = screen.getAllByRole('button').map((b) => b.textContent?.trim() ?? '').filter(Boolean);
    const navOnly = labels.filter((l) => l !== 'Nebu. Studio' && l !== 'Cerrar sesión');
    expect(navOnly[0]).toBe('Resumen');
    expect(navOnly[navOnly.length - 1]).toBe('Ajustes');
    expect(navOnly.indexOf('Leads')).toBeLessThan(navOnly.indexOf('Proyectos'));
    expect(navOnly.indexOf('Proyectos')).toBeLessThan(navOnly.indexOf('Finanzas'));
  });

  it('para el cliente muestra su flujo directo (Resumen, Mi proyecto, Pagos, Notificaciones y Ajustes abajo) sin grupos internos', () => {
    authMock.value = {
      user: { id: 'c' },
      profile: { role: 'cliente', full_name: 'Paul' },
      isAdmin: false,
      isCliente: true,
      signOut: vi.fn(),
    };
    render(<AppSidebar open onClose={() => {}} />);
    expect(screen.queryByText('Comercial')).toBeNull();
    expect(screen.queryByText('Administración')).toBeNull();
    const labels = screen.getAllByRole('button').map((b) => b.textContent?.trim() ?? '').filter(Boolean);
    const navOnly = labels.filter((l) => l !== 'Nebu. Studio' && l !== 'Cerrar sesión');
    expect(navOnly).toEqual(['Resumen', 'Mi proyecto', 'Pagos', 'Notificaciones', 'Ajustes']);
  });
});
