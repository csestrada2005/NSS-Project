import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const plat = vi.hoisted(() => ({ staticAuthSetAdminPassword: vi.fn(), staticAuthSetAdmin: vi.fn(), staticAuthStatus: vi.fn(), staticAuthUsers: vi.fn(), staticAuthSetSignup: vi.fn(), staticAuthSetupEmail: vi.fn(), staticAuthSetConfirmation: vi.fn(), staticGoogleOwn: vi.fn(async () => null) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: toast }));
const confirmDlg = vi.hoisted(() => ({ wyrdConfirm: vi.fn(), wyrdPrompt: vi.fn() }));
vi.mock('@/components/ui/wyrdDialog', () => confirmDlg);
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), lang: 'es' }) }));
vi.mock('../../brand/LoadingSquares', () => ({ default: () => <span>cargando</span> }));

import { StaticUsersPanel } from './StaticUsersPanel';

const ST = { enabled: true, signupOpen: true, confirmEmail: false, email: { available: true, active: true, sender: 'noreply@nebustudio.com' } };
const users = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ email: `u${from + i}@x.test`, created_at: '2026-11-01T10:00:00Z', last_sign_in_at: i === 0 ? null : '2026-11-10T10:00:00Z' }));
beforeEach(() => {
  vi.clearAllMocks();
  plat.staticAuthStatus.mockResolvedValue(ST);
  plat.staticAuthUsers.mockResolvedValue({ users: users(2), total: 2, page: 1, perPage: 50 });
  plat.staticAuthSetSignup.mockResolvedValue(false);
});

describe('StaticUsersPanel (D3)', () => {
  it('cuentas apagadas: lo dice y no pide la lista', async () => {
    plat.staticAuthStatus.mockResolvedValue({ ...ST, enabled: false });
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('staticAuth.off')).toBeTruthy();
    expect(plat.staticAuthUsers).not.toHaveBeenCalled();
  });

  it('cuentas encendidas: cuántos usuarios hay y la lista de solo lectura (correo, registro, último acceso; «Nunca» si no ha entrado)', async () => {
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('staticAuth.total:{"count":2}')).toBeTruthy();
    expect(screen.getByText('u0@x.test')).toBeTruthy();
    expect(screen.getByText('u1@x.test')).toBeTruthy();
    expect(screen.getByText('staticAuth.never')).toBeTruthy();               // u0 nunca ha entrado
    expect(screen.queryByText('staticAuth.prev')).toBeNull();                 // una sola página: sin paginador
    expect(screen.queryByRole('button', { name: /borrar|delete/i })).toBeNull();   // no se borran usuarios aquí
  });

  it('más de 50: pagina de 50 en 50', async () => {
    plat.staticAuthUsers.mockImplementation(async (_p: string, page: number) => ({ users: users(page === 1 ? 50 : 20, page === 1 ? 0 : 50), total: 70, page, perPage: 50 }));
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('u49@x.test')).toBeTruthy();
    fireEvent.click(screen.getByText('staticAuth.next'));
    expect(await screen.findByText('u69@x.test')).toBeTruthy();
    expect(plat.staticAuthUsers).toHaveBeenLastCalledWith('p1', 2);
    expect((screen.getByText('staticAuth.next') as HTMLButtonElement).disabled).toBe(true);
  });

  it('el interruptor de registro cambia con lo que Supabase confirmó; si falla avisa y el interruptor se queda como estaba', async () => {
    render(<StaticUsersPanel projectId="p1" />);
    const sw = (await screen.findByRole('switch', { name: 'staticAuth.signup' })) as HTMLInputElement;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    await waitFor(() => expect(plat.staticAuthSetSignup).toHaveBeenCalledWith('p1', false));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'staticAuth.signup' }).getAttribute("aria-checked")).toBe("false"));
    plat.staticAuthSetSignup.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('switch', { name: 'staticAuth.signup' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticAuth.signupFailed'));
    expect(screen.getByRole('switch', { name: 'staticAuth.signup' }).getAttribute("aria-checked")).toBe("false");
  });

  it('si no se puede leer el estado no adivina', async () => {
    plat.staticAuthStatus.mockResolvedValue(null);
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('staticAuth.unknown')).toBeTruthy();
  });

  it('cuando el chat enciende las cuentas vuelve a leer', async () => {
    plat.staticAuthStatus.mockResolvedValue({ ...ST, enabled: false });
    render(<StaticUsersPanel projectId="p1" />);
    await screen.findByText('staticAuth.off');
    plat.staticAuthStatus.mockResolvedValue(ST);
    window.dispatchEvent(new Event('wyrd:site-db-changed'));
    expect(await screen.findByText('u0@x.test')).toBeTruthy();
  });

  it('D3b: confirmación de correo: se enciende con lo que Supabase confirmó y avisa si falla', async () => {
    plat.staticAuthSetConfirmation.mockResolvedValue(true);
    render(<StaticUsersPanel projectId="p1" />);
    const sw = (await screen.findByRole('switch', { name: 'staticAuth.confirm' })) as HTMLInputElement;
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    await waitFor(() => expect(plat.staticAuthSetConfirmation).toHaveBeenCalledWith('p1', true));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'staticAuth.confirm' }).getAttribute("aria-checked")).toBe("true"));
    plat.staticAuthSetConfirmation.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('switch', { name: 'staticAuth.confirm' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticAuth.confirmFailed'));
  });

  it('D3b: sin correo activo el interruptor de confirmación está desactivado; con cuentas y envío posible el correo se activa solo, una vez', async () => {
    plat.staticAuthStatus.mockResolvedValueOnce({ ...ST, email: { available: true, active: false, sender: null } }).mockResolvedValue({ ...ST, email: { available: true, active: false, sender: null } });
    plat.staticAuthSetupEmail.mockResolvedValue(false);                        // no se pudo activar
    render(<StaticUsersPanel projectId="p1" />);
    const sw = (await screen.findByRole('switch', { name: 'staticAuth.confirm' })) as HTMLInputElement;
    expect(sw.disabled).toBe(true);
    expect(screen.getByText('staticAuth.mailOff')).toBeTruthy();
    expect(plat.staticAuthSetupEmail).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('wyrd:site-db-changed'));                   // otra lectura no vuelve a intentarlo
    await screen.findByText('u0@x.test');
    expect(plat.staticAuthSetupEmail).toHaveBeenCalledTimes(1);
  });

  it('D3b: si Wyrd activa el correo al abrir, el panel lo muestra activo', async () => {
    plat.staticAuthStatus.mockResolvedValueOnce({ ...ST, email: { available: true, active: false, sender: null } }).mockResolvedValue(ST);
    plat.staticAuthSetupEmail.mockResolvedValue(true);
    render(<StaticUsersPanel projectId="p1" />);
    expect(await screen.findByText('staticAuth.mailOn')).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'staticAuth.confirm' }) as HTMLInputElement).disabled).toBe(false);
  });

  it('D4: columna Administrador; marcar pide confirmación con el correo y solo con el sí llama al servidor; quitar es inmediato', async () => {
    plat.staticAuthUsers.mockResolvedValue({ users: [{ id: 'id-a', admin: false, email: 'a@x.test', created_at: null, last_sign_in_at: null }, { id: 'id-b', admin: true, email: 'b@x.test', created_at: null, last_sign_in_at: null }], total: 2, page: 1, perPage: 50 });
    plat.staticAuthSetAdmin.mockImplementation(async (_p: string, _u: string, on: boolean) => on);
    render(<StaticUsersPanel projectId="p1" />);
    const sa = await screen.findByRole('switch', { name: 'staticAuth.colAdmin a@x.test' });
    const sb = screen.getByRole('switch', { name: 'staticAuth.colAdmin b@x.test' });
    expect(sa.getAttribute('aria-checked')).toBe('false');
    expect(sb.getAttribute('aria-checked')).toBe('true');
    confirmDlg.wyrdConfirm.mockResolvedValueOnce(false);
    fireEvent.click(sa);
    await waitFor(() => expect(confirmDlg.wyrdConfirm).toHaveBeenCalledTimes(1));
    expect(confirmDlg.wyrdConfirm.mock.calls[0][0].message).toBe('staticAuth.adminConfirm:{"email":"a@x.test"}');
    expect(plat.staticAuthSetAdmin).not.toHaveBeenCalled();                    // dijo que no
    confirmDlg.wyrdConfirm.mockResolvedValueOnce(true);
    fireEvent.click(sa);
    await waitFor(() => expect(plat.staticAuthSetAdmin).toHaveBeenCalledWith('p1', 'id-a', true));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'staticAuth.colAdmin a@x.test' }).getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(sb);                                                       // quitar: sin confirmación
    await waitFor(() => expect(plat.staticAuthSetAdmin).toHaveBeenCalledWith('p1', 'id-b', false));
    expect(confirmDlg.wyrdConfirm).toHaveBeenCalledTimes(2);
  });

  it('D4: si el servidor no pudo cambiar al administrador, avisa y el interruptor se queda como estaba', async () => {
    plat.staticAuthUsers.mockResolvedValue({ users: [{ id: 'id-b', admin: true, email: 'b@x.test', created_at: null, last_sign_in_at: null }], total: 1, page: 1, perPage: 50 });
    plat.staticAuthSetAdmin.mockResolvedValue(null);
    render(<StaticUsersPanel projectId="p1" />);
    fireEvent.click(await screen.findByRole('switch', { name: 'staticAuth.colAdmin b@x.test' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticAuth.adminFailed'));
    expect(screen.getByRole('switch', { name: 'staticAuth.colAdmin b@x.test' }).getAttribute('aria-checked')).toBe('true');
  });

  it('D4: el botón Contraseña solo sale en administradores; pide la clave oculta, valida el largo y solo entonces llama al servidor', async () => {
    plat.staticAuthUsers.mockResolvedValue({ users: [{ id: 'id-a', admin: false, email: 'a@x.test', created_at: null, last_sign_in_at: null }, { id: 'id-b', admin: true, email: 'b@x.test', created_at: null, last_sign_in_at: null }], total: 2, page: 1, perPage: 50 });
    plat.staticAuthSetAdminPassword.mockResolvedValue({ ok: true });
    render(<StaticUsersPanel projectId="p1" />);
    const btn = await screen.findByRole('button', { name: 'staticAuth.setPassword b@x.test' });
    expect(screen.queryByRole('button', { name: 'staticAuth.setPassword a@x.test' })).toBeNull();   // usuario normal: sin botón
    confirmDlg.wyrdPrompt.mockResolvedValueOnce(null);
    fireEvent.click(btn);
    await waitFor(() => expect(confirmDlg.wyrdPrompt).toHaveBeenCalledTimes(1));
    expect(confirmDlg.wyrdPrompt.mock.calls[0][0].secret).toBe(true);
    expect(plat.staticAuthSetAdminPassword).not.toHaveBeenCalled();             // canceló
    confirmDlg.wyrdPrompt.mockResolvedValueOnce('corta');
    fireEvent.click(btn);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticAuth.passwordShort'));
    expect(plat.staticAuthSetAdminPassword).not.toHaveBeenCalled();             // muy corta: ni se envía
    confirmDlg.wyrdPrompt.mockResolvedValueOnce('una-clave-larga');
    fireEvent.click(btn);
    await waitFor(() => expect(plat.staticAuthSetAdminPassword).toHaveBeenCalledWith('p1', 'id-b', 'una-clave-larga'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('staticAuth.passwordSaved'));
    plat.staticAuthSetAdminPassword.mockResolvedValueOnce({ ok: false, code: 'WEAK_PASSWORD' });
    confirmDlg.wyrdPrompt.mockResolvedValueOnce('otra-clave-larga');
    fireEvent.click(btn);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticAuth.passwordWeak'));
  });

  it('la lista de usuarios va DENTRO de la misma tarjeta que el contador y el interruptor de registro (no en una caja aparte)', async () => {
    render(<StaticUsersPanel projectId="p1" />);
    const total = await screen.findByText('staticAuth.total:{"count":2}');
    const card = total.closest('[data-card]') as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.contains(screen.getByRole('switch', { name: 'staticAuth.signup' }))).toBe(true);
    expect(card.contains(screen.getByText('u0@x.test'))).toBe(true);
    expect(card.contains(screen.getByText('u1@x.test'))).toBe(true);
    // las demás tarjetas (correo, Google) quedan DESPUÉS de la lista
    const mail = screen.getByRole('switch', { name: 'staticAuth.confirm' }).closest('[data-card]') as HTMLElement;
    expect(mail).not.toBe(card);
    expect(card.compareDocumentPosition(mail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
