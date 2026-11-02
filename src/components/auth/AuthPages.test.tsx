import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const auth = vi.hoisted(() => ({
  value: { user: { id: 'u1', email: 'sam@nebustudio.com' }, profile: { pending_role: 'marketing' as string | null }, loading: false, signOut: vi.fn(), signInWithGoogle: vi.fn() },
}));
const db = vi.hoisted(() => ({ update: vi.fn(), eq: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth.value }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: { getInstance: () => ({ client: { from: () => ({ update: (p: unknown) => { db.update(p); return { eq: async (...a: unknown[]) => { db.eq(...a); return { error: null }; } }; } }) } }) },
}));

import { AuthFrame, AuthSplash } from './AuthFrame';
import { Login } from './Login';
import RoleSelectionPage from '@/pages/RoleSelectionPage';
import PendingApprovalPage from '@/pages/PendingApprovalPage';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  auth.value = { user: { id: 'u1', email: 'sam@nebustudio.com' }, profile: { pending_role: 'marketing' }, loading: false, signOut: vi.fn(), signInWithGoogle: vi.fn() };
});

describe('AuthFrame (marco de las páginas de entrada)', () => {
  it('es claro por defecto (como la landing), trae el búho como imagen con nombre y un interruptor de tema', () => {
    const { container } = render(<AuthFrame><p>contenido</p></AuthFrame>);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(container.querySelector('.np-auth')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Nebu Studio' }).className).toContain('np-owl');
    expect(screen.getByText('contenido')).toBeTruthy();
    expect(screen.getByLabelText('Cambiar a tema oscuro')).toBeTruthy();
  });

  it('el interruptor cambia a oscuro y recuerda la preferencia (la misma que usan el CRM y Wyrd)', () => {
    render(<AuthFrame><span /></AuthFrame>);
    fireEvent.click(screen.getByLabelText('Cambiar a tema oscuro'));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('nebu-theme')).toBe('dark');
    expect(screen.getByLabelText('Cambiar a tema claro')).toBeTruthy();
  });

  it('respeta un tema oscuro guardado; el búho del login es el grande y el de las demás pantallas el normal', () => {
    localStorage.setItem('nebu-theme', 'dark');
    const { rerender } = render(<AuthFrame owl="lg"><span /></AuthFrame>);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('img', { name: 'Nebu Studio' }).className).toContain('np-owl-lg');
    rerender(<AuthFrame><span /></AuthFrame>);
    expect(screen.getByRole('img', { name: 'Nebu Studio' }).className).not.toContain('np-owl-lg');
  });

  it('AuthSplash centra su contenido con el mismo estilo', () => {
    const { container } = render(<AuthSplash><span>cargando</span></AuthSplash>);
    expect(container.querySelector('.np-auth .np-auth-center')?.textContent).toBe('cargando');
  });
});

describe('Login', () => {
  it('«Entrar con Google» llama al inicio de sesión y trae el búho grande', () => {
    render(<Login />);
    fireEvent.click(screen.getByText('Entrar con Google'));
    expect(auth.value.signInWithGoogle).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('img', { name: 'Nebu Studio' }).className).toContain('np-owl-lg');
    expect(screen.getByText('Bienvenido a Nebu Studio System, tu constructor y administrador personalizado')).toBeTruthy();
  });

  it('mientras carga la sesión muestra la pantalla de carga (el búho que se dibuja) y no el botón', () => {
    auth.value.loading = true;
    const { container } = render(<Login />);
    expect(screen.queryByText('Entrar con Google')).toBeNull();
    expect(container.querySelector('.np-auth .np-auth-center')).toBeTruthy();
  });
});

describe('RoleSelectionPage', () => {
  it('ofrece los 5 roles como opciones; «Continuar» está apagado hasta elegir y pide el rol elegido', async () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    render(<RoleSelectionPage />);
    const options = screen.getAllByRole('radio');
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('Vendedor'), expect.stringContaining('Desarrollador'), expect.stringContaining('Marketing'), expect.stringContaining('Diseñadora'), expect.stringContaining('Finanzas'),
    ]);
    const go = screen.getByText('Continuar') as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(options[2]);
    expect(options[2].getAttribute('aria-checked')).toBe('true');
    expect(options[2].getAttribute('data-on')).toBe('true');
    expect(options[0].getAttribute('aria-checked')).toBe('false');
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(db.update).toHaveBeenCalledWith({ pending_role: 'marketing' }));
    expect(db.eq).toHaveBeenCalledWith('id', 'u1');
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('por ahora (dominio sin exigir, pedido de Samuel) cualquier correo puede pedir rol: ve las opciones y «Continuar»', () => {
    auth.value.user = { id: 'u2', email: 'persona@gmail.com' };
    render(<RoleSelectionPage />);
    expect(screen.queryByText(/No puedes pedir un rol con este correo/)).toBeNull();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByText('Continuar')).toBeTruthy();
  });

  it('«Cerrar sesión» cierra la sesión', () => {
    render(<RoleSelectionPage />);
    fireEvent.click(screen.getByText('Cerrar sesión'));
    expect(auth.value.signOut).toHaveBeenCalled();
  });
});

describe('PendingApprovalPage', () => {
  it('muestra el rol que se pidió y deja cerrar sesión', () => {
    render(<PendingApprovalPage />);
    expect(screen.getByText('Aprobación pendiente')).toBeTruthy();
    expect(screen.getByText('Solicitado: Marketing')).toBeTruthy();
    fireEvent.click(screen.getByText('Cerrar sesión'));
    expect(auth.value.signOut).toHaveBeenCalled();
  });

  it('sin rol pedido no muestra la etiqueta', () => {
    auth.value.profile = { pending_role: null };
    render(<PendingApprovalPage />);
    expect(screen.queryByText(/Solicitado:/)).toBeNull();
  });
});
