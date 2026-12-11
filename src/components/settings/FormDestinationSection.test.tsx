import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer t' }) }) } }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), lang: 'es' }) }));

import { FormDestinationSection } from './FormDestinationSection';

const reply = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }));
beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('FormDestinationSection (Ajustes → Correo)', () => {
  it('sin destino guardado y con Google conectado, el campo muestra el correo de Google (editable) y lo explica', async () => {
    vi.stubGlobal('fetch', reply({ email: '', googleEmail: 'dueno@gmail.com' }));
    render(<FormDestinationSection projectId="p1" />);
    const input = (await screen.findByDisplayValue('dueno@gmail.com')) as HTMLInputElement;
    expect(screen.getByText('email.form.googleDefault:{"email":"dueno@gmail.com"}')).toBeTruthy();
    fireEvent.change(input, { target: { value: 'otro@negocio.test' } });
    expect(input.value).toBe('otro@negocio.test');                                   // editable
  });

  it('con un destino ya guardado manda el guardado (no el de Google) y solo avisa qué cuenta de Google se usa', async () => {
    vi.stubGlobal('fetch', reply({ email: 'yo@negocio.test', googleEmail: 'dueno@gmail.com' }));
    render(<FormDestinationSection projectId="p1" />);
    expect(await screen.findByDisplayValue('yo@negocio.test')).toBeTruthy();
    expect(screen.getByText('email.form.googleOther:{"email":"dueno@gmail.com"}')).toBeTruthy();
  });

  it('sin Google ni destino el campo queda vacío y sin aviso de Google', async () => {
    const f = reply({ email: '', googleEmail: null });
    vi.stubGlobal('fetch', f);
    render(<FormDestinationSection projectId="p1" />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect((screen.getAllByRole('textbox')[0] as HTMLInputElement).value).toBe('');
    expect(screen.queryByText(/email\.form\.google/)).toBeNull();
  });
});
