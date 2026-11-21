import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getWyrdRules: vi.fn(), saveWyrdRules: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'dev' }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { role: auth.role } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import RulesPage from './RulesPage';

beforeEach(() => { vi.clearAllMocks(); auth.role = 'dev'; svc.saveWyrdRules.mockResolvedValue(true); });

describe('RulesPage', () => {
  it('vacía: el desarrollador ve el aviso y no puede editar', async () => {
    svc.getWyrdRules.mockResolvedValue('');
    render(<RulesPage />);
    expect(await screen.findByText('El admin aún no escribió las reglas.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('con texto: el desarrollador lo lee sin poder editarlo', async () => {
    svc.getWyrdRules.mockResolvedValue('No se toca el pipeline.');
    render(<RulesPage />);
    expect(await screen.findByText('No se toca el pipeline.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('Guardar')).toBeNull();
  });

  it('el admin edita y guarda; el botón sólo se enciende si cambió algo', async () => {
    auth.role = 'admin';
    svc.getWyrdRules.mockResolvedValue('');
    render(<RulesPage />);
    const box = await screen.findByRole('textbox');
    expect((screen.getByText('Guardar') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'Regla 1' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.saveWyrdRules).toHaveBeenCalledWith('Regla 1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('si no se puede guardar, avisa y no dice que se guardó', async () => {
    auth.role = 'admin';
    svc.getWyrdRules.mockResolvedValue('');
    svc.saveWyrdRules.mockResolvedValue(false);
    render(<RulesPage />);
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('si no se puede leer, lo dice', async () => {
    svc.getWyrdRules.mockResolvedValue(null);
    render(<RulesPage />);
    expect(await screen.findByText('No se pudieron cargar las reglas.')).toBeTruthy();
  });
});
