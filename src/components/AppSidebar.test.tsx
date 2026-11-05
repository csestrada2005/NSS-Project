import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ pathname: '/' }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'a' }, profile: { role: 'admin', full_name: 'Ana' }, signOut: vi.fn() }) }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({ unreadCount: 0 }) }), { virtual: true });

import AppSidebar from './AppSidebar';

describe('AppSidebar', () => {
  it('los paneles salen en orden alfabético y Ajustes queda hasta abajo', () => {
    render(<AppSidebar open onClose={() => {}} />);
    const labels = screen.getAllByRole('button').map((b) => b.textContent?.trim() ?? '').filter(Boolean);
    const known = ['Ajustes', 'Analista', 'Clientes', 'Contenido', 'Créditos', 'Deals', 'Equipo', 'Finanzas', 'Forge', 'Grupos', 'Leads', 'Notificaciones', 'Oficina', 'Pendientes', 'Resumen', 'Roles'];
    const seen = labels.filter((l) => known.includes(l));
    expect(seen.length).toBeGreaterThan(8);
    expect(seen[seen.length - 1]).toBe('Ajustes');
    const rest = seen.slice(0, -1);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'es')));
  });
});
