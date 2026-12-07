import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { viewKind, openFileViewer } from './fileViewer';

describe('UX5 visor de archivos', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('decide cómo se ve por tipo o por extensión', () => {
    expect(viewKind('foto.JPG')).toBe('image');
    expect(viewKind('x', 'image/png')).toBe('image');
    expect(viewKind('comprobante.pdf')).toBe('pdf');
    expect(viewKind('notas.txt')).toBe('text');
    expect(viewKind('sitio.zip', 'application/zip')).toBe('other');
  });

  it('abre encima de la página y Esc lo cierra', async () => {
    await act(async () => { openFileViewer({ name: 'foto.png', url: 'https://example.test/foto.png' }); });
    expect(document.querySelector('[data-testid="file-viewer"] img')?.getAttribute('src')).toBe('https://example.test/foto.png');
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(document.querySelector('[data-testid="file-viewer"]')).toBeNull();
  });

  it('sin dirección dice que no se pudo abrir', async () => {
    await act(async () => { openFileViewer({ name: 'site.webmanifest', url: '' }); });
    expect(document.querySelector('[data-testid="file-viewer"]')?.textContent).toMatch(/No se pudo abrir|Could not open/);
  });
});
