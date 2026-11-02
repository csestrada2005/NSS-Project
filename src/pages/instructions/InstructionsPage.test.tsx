import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getRoleInstructions: vi.fn(), saveRoleInstructions: vi.fn(), INSTRUCTION_ROLES: ['vendedor', 'marketing', 'disenadora', 'finanzas', 'socio'] }));
const auth = vi.hoisted(() => ({ role: 'vendedor' }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, profile: { role: auth.role } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import InstructionsPage from './InstructionsPage';

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'vendedor';
  svc.getRoleInstructions.mockResolvedValue({ vendedor: 'Reclama leads del Pool.' });
  svc.saveRoleInstructions.mockResolvedValue(true);
});

describe('InstructionsPage', () => {
  it('cada rol ve el texto de su rol, sin editor', async () => {
    render(<InstructionsPage />);
    expect(await screen.findByText('Reclama leads del Pool.')).toBeTruthy();
    expect(screen.queryByText('Guardar')).toBeNull();
  });

  it('sin texto escrito avisa que el admin aún no lo escribe', async () => {
    auth.role = 'marketing';
    render(<InstructionsPage />);
    expect(await screen.findByText(/aún no escribe las instrucciones de tu rol/)).toBeTruthy();
  });

  it('el admin elige un rol, edita y guarda con su id; guardar está apagado sin cambios', async () => {
    auth.role = 'admin';
    render(<InstructionsPage />);
    const box = await screen.findByLabelText('Escribe las instrucciones de este rol…');
    expect((box as HTMLTextAreaElement).value).toBe('Reclama leads del Pool.');
    expect((screen.getByText('Guardar') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Marketing' }));
    expect((box as HTMLTextAreaElement).value).toBe('');
    fireEvent.change(box, { target: { value: 'Sube el carrusel los lunes.' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.saveRoleInstructions).toHaveBeenCalledWith('marketing', 'Sube el carrusel los lunes.', 'me'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('si falla guardar avisa y no borra el texto', async () => {
    auth.role = 'admin';
    svc.saveRoleInstructions.mockResolvedValue(false);
    render(<InstructionsPage />);
    const box = await screen.findByLabelText('Escribe las instrucciones de este rol…');
    fireEvent.change(box, { target: { value: 'Nuevo texto' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((box as HTMLTextAreaElement).value).toBe('Nuevo texto');
  });
});
