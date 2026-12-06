import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChatInterface } from '../ChatInterface';
import { platformService, type ProjectAsset } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';

// Bloque 3 (2026-10-07): adjuntar en el chat — fichas, aviso de créditos, envío
// con los adjuntos, y si la lectura falla vuelven adjuntos y texto (3A).

const pdf: ProjectAsset = {
  id: 'b', kind: 'document', public_url: 'https://cdn/p/menu.pdf', mime_type: 'application/pdf', size_bytes: 10,
  original_size: 10, original_name: 'menu.pdf', width: null, height: null, created_at: '2026-10-07',
};

const fileInput = (container: HTMLElement) =>
  container.querySelector('input[type="file"]') as HTMLInputElement;

describe('Adjuntos del chat', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('sube al elegir, avisa que gasta créditos y manda los adjuntos con el mensaje', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'uploadAsset').mockResolvedValue(pdf);
    const onSend = vi.fn().mockResolvedValue({ success: true, modifiedFiles: [] });
    const { container } = render(<ChatInterface isLoading={false} onSendMessage={onSend} selectedElement={null} projectId="p" />);

    await userEvent.upload(fileInput(container), new File(['%PDF-'], 'menu.pdf', { type: 'application/pdf' }));
    await screen.findByText('La IA lo leerá · no se publica · gasta créditos');
    screen.getByText('menu.pdf');

    await userEvent.type(screen.getByPlaceholderText(/.+/), 'Haz el menú con este PDF{Enter}');
    await waitFor(() => expect(onSend).toHaveBeenCalled());
    expect(onSend.mock.calls[0][0]).toBe('Haz el menú con este PDF');
    expect(onSend.mock.calls[0][4]).toEqual([pdf]);
    // Enviado: la ficha se va.
    await waitFor(() => expect(screen.queryByText('menu.pdf')).toBeNull());
  });

  it('si la lectura falla, vuelven la ficha y el texto para reintentar', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'uploadAsset').mockResolvedValue(pdf);
    const onSend = vi.fn().mockResolvedValue({ success: false, modifiedFiles: [], error: 'ATTACHMENT_READ_FAILED', errorReason: 'menu.pdf' });
    const { container } = render(<ChatInterface isLoading={false} onSendMessage={onSend} selectedElement={null} projectId="p" />);

    await userEvent.upload(fileInput(container), new File(['%PDF-'], 'menu.pdf', { type: 'application/pdf' }));
    await screen.findByText('La IA lo leerá · no se publica · gasta créditos');
    const box = screen.getByPlaceholderText(/.+/) as HTMLInputElement;
    await userEvent.type(box, 'Haz el menú{Enter}');

    await screen.findByText('menu.pdf');
    await waitFor(() => expect(box.value).toBe('Haz el menú'));
  });

  it('una subida fallida se marca y no se envía', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'uploadAsset').mockRejectedValue(new Error('formato no permitido: image/gif'));
    const onSend = vi.fn().mockResolvedValue({ success: true, modifiedFiles: [] });
    const { container } = render(<ChatInterface isLoading={false} onSendMessage={onSend} selectedElement={null} projectId="p" />);

    await userEvent.upload(fileInput(container), new File(['x'], 'foto.png', { type: 'image/png' }));
    await screen.findByText('No se pudo subir: formato no permitido: image/gif');
    await userEvent.type(screen.getByPlaceholderText(/.+/), 'hola{Enter}');
    await waitFor(() => expect(onSend).toHaveBeenCalled());
    expect(onSend.mock.calls[0][4]).toEqual([]);
  });

  it('el clip abre directo el selector (sin menú) y la foto dice que se guarda en el sitio', async () => {
    setForgeLang('es');
    const foto: ProjectAsset = {
      id: 'f1', kind: 'image', public_url: 'https://cdn/p/hero.webp', mime_type: 'image/webp', size_bytes: 10,
      original_size: 10, original_name: 'hero.jpg', width: 800, height: 600, created_at: '2026-10-08',
    };
    vi.spyOn(platformService, 'uploadAsset').mockResolvedValue(foto);
    const { container } = render(<ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} projectId="p" />);
    const click = vi.spyOn(fileInput(container), 'click');
    await userEvent.click(screen.getByLabelText('Adjuntar'));
    expect(click).toHaveBeenCalled();
    expect(screen.queryByRole('menuitem')).toBeNull();
    await userEvent.upload(fileInput(container), new File(['x'], 'hero.jpg', { type: 'image/jpeg' }));
    await screen.findByText('Se guardará en el sitio · la IA la mirará (gasta créditos)');
  });

  it('CLIP2: un zip = una ficha; sus archivos suben tal cual y viajan con su ruta', async () => {
    setForgeLang('es');
    const JSZip = (await import('jszip')).default;
    const z = new JSZip();
    z.file('favicon.ico', 'ico');
    z.file('assets/img/icono-192.png', 'png');
    z.file('otra.html', '<p>x</p>');
    const zipFile = new File([await z.generateAsync({ type: 'uint8array' })], 'seo.zip', { type: 'application/zip' });
    const up = vi.spyOn(platformService, 'uploadAsset').mockImplementation(async (_p, f) => ({ ...pdf, id: f.name, kind: 'file', original_name: f.name }));
    const onSend = vi.fn().mockResolvedValue({ success: true, modifiedFiles: [] });
    const { container } = render(<ChatInterface isLoading={false} onSendMessage={onSend} selectedElement={null} projectId="p" />);
    await userEvent.upload(fileInput(container), zipFile);
    await screen.findByText('Zip · 2 archivos para el sitio · se salta 1 (otra.html)');
    expect(up.mock.calls.map((c) => [c[1].name, c[1].raw]).sort()).toEqual([['assets/img/icono-192.png', true], ['favicon.ico', true]]);
    await userEvent.type(screen.getByPlaceholderText(/.+/), 'conecta el favicon{Enter}');
    await waitFor(() => expect(onSend).toHaveBeenCalled());
    expect(onSend.mock.calls[0][4].map((a: ProjectAsset) => a.sitePath).sort()).toEqual(['assets/img/icono-192.png', 'favicon.ico']);
  });

  it('CLIP2: un zip con sitio completo sale en rojo', async () => {
    setForgeLang('es');
    const JSZip = (await import('jszip')).default;
    const z = new JSZip();
    z.file('index.html', '<p>x</p>');
    const { container } = render(<ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} projectId="p" />);
    await userEvent.upload(fileInput(container), new File([await z.generateAsync({ type: 'uint8array' })], 'sitio.zip', { type: 'application/zip' }));
    await screen.findByText(/sitio completo: usa «Reemplazar diseño»/);
  });

  it('CLIP2: la ficha del zip dice «1 archivo» y «se salta 1» en singular', async () => {
    setForgeLang('es');
    const JSZip = (await import('jszip')).default;
    const z = new JSZip();
    z.file('assets/a.webp', 'w');
    z.file('otra.html', 'x');
    vi.spyOn(platformService, 'uploadAsset').mockImplementation(async (_p, f) => ({ ...pdf, id: f.name, kind: 'file', original_name: f.name }));
    const { container } = render(<ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} projectId="p" />);
    await userEvent.upload(fileInput(container), new File([await z.generateAsync({ type: 'uint8array' })], 'r.zip', { type: 'application/zip' }));
    await screen.findByText('Zip · 1 archivo para el sitio · se salta 1 (otra.html)');
  });

  it('sin proyecto el clip queda inerte', () => {
    setForgeLang('es');
    render(<ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} />);
    expect((screen.getByLabelText('Adjuntar') as HTMLButtonElement).disabled).toBe(true);
  });
});
