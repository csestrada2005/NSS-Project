import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const plat = vi.hoisted(() => ({ staticGoogleOwn: vi.fn(), staticGoogleOwnSave: vi.fn(), staticGoogleOwnRequireReset: vi.fn(), staticGoogleOwnOff: vi.fn(), staticAuthSetConfirmation: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: toast }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), lang: 'es' }) }));

import { StaticGoogleOwn } from './StaticGoogleOwn';

const VALUES = { authorizedDomains: ['tienda.mx', 'supabase.co'], jsOrigins: ['https://tienda.mx'], redirectUri: 'https://ref.supabase.co/auth/v1/callback' };
const OWN = { configured: false, clientIdHint: null, customDomain: null as string | null, values: VALUES, conditions: { confirmEmail: true, unverified: 0 } };
const ID = 'abcdefghijklmnop-1234.apps.googleusercontent.com';
beforeEach(() => { vi.clearAllMocks(); plat.staticGoogleOwn.mockResolvedValue(OWN); });

describe('StaticGoogleOwn (D3c)', () => {
  it('muestra los valores para copiar y guarda; el secreto se borra del campo al enviarlo', async () => {
    plat.staticGoogleOwnSave.mockResolvedValue(true);
    const onChanged = vi.fn();
    render(<StaticGoogleOwn projectId="p1" emailActive onChanged={onChanged} />);
    expect(await screen.findByText('https://ref.supabase.co/auth/v1/callback')).toBeTruthy();
    expect(screen.getByText('tienda.mx')).toBeTruthy();
    const save = screen.getByRole('button', { name: 'googleOwn.save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);                                         // sin ID ni secreto
    fireEvent.change(screen.getByLabelText('googleOwn.clientId'), { target: { value: ID } });
    const secret = screen.getByLabelText('googleOwn.clientSecret') as HTMLInputElement;
    fireEvent.change(secret, { target: { value: 'GOCSPX-secreto-largo' } });
    fireEvent.click(save);
    await waitFor(() => expect(plat.staticGoogleOwnSave).toHaveBeenCalledWith('p1', ID, 'GOCSPX-secreto-largo'));
    await waitFor(() => expect(secret.value).toBe(''));
    expect(onChanged).toHaveBeenCalled();
  });

  it('sin confirmación de correo no deja guardar y ofrece encenderla; con usuarios sin verificar dice cuántos y ofrece exigir la contraseña', async () => {
    plat.staticGoogleOwn.mockResolvedValue({ ...OWN, conditions: { confirmEmail: false, unverified: 3 } });
    plat.staticAuthSetConfirmation.mockResolvedValue(true);
    plat.staticGoogleOwnRequireReset.mockResolvedValue(3);
    render(<StaticGoogleOwn projectId="p1" emailActive onChanged={() => {}} />);
    expect(await screen.findByText('googleOwn.needConfirm')).toBeTruthy();
    expect(screen.getByText('googleOwn.unverified:{"count":3}')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('googleOwn.clientId'), { target: { value: ID } });
    fireEvent.change(screen.getByLabelText('googleOwn.clientSecret'), { target: { value: 'GOCSPX-secreto-largo' } });
    expect((screen.getByRole('button', { name: 'googleOwn.save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'googleOwn.enableConfirm' }));
    await waitFor(() => expect(plat.staticAuthSetConfirmation).toHaveBeenCalledWith('p1', true));
    fireEvent.click(screen.getByRole('button', { name: 'googleOwn.requireReset' }));
    await waitFor(() => expect(plat.staticGoogleOwnRequireReset).toHaveBeenCalledWith('p1'));
  });

  it('sin el correo de cuentas activo no ofrece encender la confirmación', async () => {
    plat.staticGoogleOwn.mockResolvedValue({ ...OWN, conditions: { confirmEmail: false, unverified: 0 } });
    render(<StaticGoogleOwn projectId="p1" emailActive={false} onChanged={() => {}} />);
    expect(await screen.findByText('googleOwn.needMail')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'googleOwn.enableConfirm' })).toBeNull();
  });

  it('configurado: dice con qué Google va y «Volver al de Wyrd» lo apaga', async () => {
    plat.staticGoogleOwn.mockResolvedValue({ ...OWN, configured: true, clientIdHint: 'jklmnop-1234' });
    plat.staticGoogleOwnOff.mockResolvedValue(true);
    render(<StaticGoogleOwn projectId="p1" emailActive onChanged={() => {}} />);
    expect(await screen.findByText('googleOwn.statusOwn:{"hint":"jklmnop-1234"}')).toBeTruthy();
    expect(screen.queryByLabelText('googleOwn.clientSecret')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'googleOwn.back' }));
    await waitFor(() => expect(plat.staticGoogleOwnOff).toHaveBeenCalledWith('p1'));
  });
});
