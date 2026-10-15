import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ClientPhotosPanel } from './ClientPhotosPanel';
import { setForgeLang } from '@/i18n/forge/lang';
import type { ClientUpload } from '@/utils/clientPhotos.js';

// "¿Tienes fotos relevantes?" (2026-10-15): chips, varias a la vez y aviso de portada.
const photo = (id: string, extra: Partial<ClientUpload> = {}): ClientUpload =>
  ({ assetId: id, url: `https://cdn/${id}.jpg`, name: `${id}.jpg`, width: 2400, height: 1600, roles: [], note: '', ...extra });

describe('Fotos del cliente', () => {
  it('chip por foto, varias a la vez y aviso de portada vertical', () => {
    setForgeLang('es');
    const onChange = vi.fn();
    const { rerender } = render(
      <ClientPhotosPanel projectId="p" uploads={[photo('a'), photo('b'), photo('c', { width: 2000, height: 3000 })]}
        onUploadsChange={onChange} onProgress={() => {}} screenshotHints={new Set(['b'])} />,
    );
    expect(screen.getByText('¿Tienes fotos relevantes?')).toBeTruthy();
    expect(screen.getByText(/Parece una captura de pantalla/)).toBeTruthy();
    // Un chip en una foto.
    fireEvent.click(screen.getAllByText('Portada')[2]);
    expect(onChange.mock.calls.at(-1)![0][2].roles).toEqual(['hero']);
    // Varias a la vez.
    fireEvent.click(screen.getByLabelText('a.jpg'));
    fireEvent.click(screen.getByLabelText('b.jpg'));
    fireEvent.click(screen.getByText('Marcar las 2 seleccionadas como:').parentElement!.querySelectorAll('button')[1]);
    const last = onChange.mock.calls.at(-1)![0] as ClientUpload[];
    expect(last.filter((u) => u.roles.includes('gallery')).map((u) => u.assetId)).toEqual(['a', 'b']);
    // La portada vertical avisa.
    rerender(
      <ClientPhotosPanel projectId="p" uploads={[photo('c', { width: 2000, height: 3000, roles: ['hero'] })]}
        onUploadsChange={onChange} onProgress={() => {}} screenshotHints={new Set()} />,
    );
    expect(screen.getByText(/es vertical/)).toBeTruthy();
  });
});
