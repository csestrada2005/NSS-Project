import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StaticSitePreview } from './StaticSitePreview';
import { platformService } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';

// Vista previa de un sitio importado (A2b, 2026-11-10): el estudio sólo pone la dirección del servidor en un marco.
const URL_OK = 'https://abcdefghijklmnopqrstuvwxyz.preview.test/';
const props = () => ({ projectId: 'p1', viewportMode: 'desktop' as const, onViewportChange: vi.fn(), onOpenMenu: vi.fn(), onOpenChat: vi.fn(), onPublish: vi.fn(), onOpenSettings: vi.fn() });

describe('StaticSitePreview', () => {
  beforeEach(() => setForgeLang('es'));
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it('pide la dirección y muestra el sitio en un marco SIN allow-same-origin cuando el servidor aísla; ya no hay aviso del carrito', async () => {
    const spy = vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    render(<StaticSitePreview {...props()} />);
    expect(screen.getByText('Preparando vista previa…')).toBeInTheDocument();
    const frame = await screen.findByTestId('static-frame');
    expect(spy).toHaveBeenCalledWith('p1');
    expect(frame).toHaveAttribute('src', URL_OK);
    const sandbox = frame.getAttribute('sandbox')!;
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-same-origin');
    expect(sandbox).not.toContain('allow-top-navigation');
    expect(screen.queryByText(/carrito/i)).toBeNull();                 // el aviso se quitó (pedido de Samuel, 2026-11-10)
  });

  it('con el aislamiento apagado el marco recupera allow-same-origin', async () => {
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: false });
    render(<StaticSitePreview {...props()} />);
    const frame = await screen.findByTestId('static-frame');
    expect(frame.getAttribute('sandbox')).toContain('allow-same-origin');
  });

  it('sin PREVIEW_HOST en el servidor: aviso claro, sin marco y sin romperse', async () => {
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: false, reason: 'NO_PREVIEW_HOST' });
    render(<StaticSitePreview {...props()} />);
    expect(await screen.findByTestId('static-unavailable')).toHaveTextContent('PREVIEW_HOST');
    expect(screen.queryByTestId('static-frame')).toBeNull();
  });

  it('si la consulta falla: mensaje y «Reintentar» que vuelve a pedir la dirección', async () => {
    const spy = vi.spyOn(platformService, 'staticPreview').mockRejectedValueOnce(new Error('HTTP 502')).mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    render(<StaticSitePreview {...props()} />);
    expect(await screen.findByTestId('static-error')).toHaveTextContent('No se pudo preparar la vista previa.');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('static-frame')).toHaveAttribute('src', URL_OK);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('el ancho del marco sigue al selector de pantalla (computadora, tablet, celular)', async () => {
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    const { rerender } = render(<StaticSitePreview {...props()} />);
    const frame = await screen.findByTestId('static-frame');
    expect(frame.parentElement).toHaveStyle({ width: '100%' });
    rerender(<StaticSitePreview {...props()} viewportMode="tablet" />);
    expect(screen.getByTestId('static-frame').parentElement).toHaveStyle({ width: '768px' });
    rerender(<StaticSitePreview {...props()} viewportMode="mobile" />);
    expect(screen.getByTestId('static-frame').parentElement).toHaveStyle({ width: '390px' });
  });

  it('«Recargar» y un archivo guardado del MISMO proyecto vuelven a montar el marco; el de otro proyecto no', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    render(<StaticSitePreview {...props()} />);
    const first = await screen.findByTestId('static-frame');
    fireEvent.click(screen.getByRole('button', { name: 'Recargar vista previa' }));
    const second = screen.getByTestId('static-frame');
    expect(second).not.toBe(first);
    act(() => { window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId: 'otro', path: 'x' } })); vi.advanceTimersByTime(1000); });
    expect(screen.getByTestId('static-frame')).toBe(second);
    act(() => { window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId: 'p1', path: 'index.html' } })); vi.advanceTimersByTime(1000); });
    expect(screen.getByTestId('static-frame')).not.toBe(second);
  });

  it('B5: la sonda avisa la página abierta; recargar se queda en ella y un re-render no recarga el marco', async () => {
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    const { rerender } = render(<StaticSitePreview {...props()} />);
    const first = await screen.findByTestId('static-frame') as HTMLIFrameElement;
    act(() => { window.dispatchEvent(new MessageEvent('message', { data: { wyrd: 'probe-ready', path: '/contacto.html' }, source: first.contentWindow })); });
    expect(first).toHaveAttribute('src', URL_OK);                       // saber la página NO recarga nada
    rerender(<StaticSitePreview {...props()} viewportMode="mobile" />);
    expect(screen.getByTestId('static-frame')).toBe(first);
    expect(screen.getByTestId('static-frame')).toHaveAttribute('src', URL_OK);
    fireEvent.click(screen.getByRole('button', { name: 'Recargar vista previa' }));
    expect(screen.getByTestId('static-frame')).toHaveAttribute('src', `${URL_OK}contacto.html`);
  });

  it('deja en la consola los milisegundos de «abrí» a «cargó» (mundo 10)', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    render(<StaticSitePreview {...props()} />);
    fireEvent.load(await screen.findByTestId('static-frame'));
    expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[static-preview\] abrir→cargado \d+ ms \(dirección lista a los \d+ ms\)$/));
    fireEvent.load(screen.getByTestId('static-frame'));
    expect(info).toHaveBeenCalledTimes(1);                           // sólo la primera carga
  });

  it('abrir en pestaña nueva apunta a la misma dirección, sin opener; menú, chat y Publicar llaman a sus manejadores; no hay botón de código', async () => {
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    const p = props();
    render(<StaticSitePreview {...p} />);
    await screen.findByTestId('static-frame');
    await userEvent.click(screen.getByRole('button', { name: /menú|menu/i }));
    await userEvent.click(screen.getByRole('button', { name: /chat/i }));
    expect(p.onOpenMenu).toHaveBeenCalledTimes(1);
    expect(p.onOpenChat).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: /ajustes|settings/i }));
    expect(p.onOpenSettings).toHaveBeenCalledTimes(1);   // la ruedita «Ajustes» abre Ajustes
    expect(p.onPublish).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /publicar|publish/i }));
    expect(p.onPublish).toHaveBeenCalledTimes(1);        // el recuadro rojo es «Publicar»
    const tab = screen.getByTestId('static-open-tab');
    expect(tab).toHaveAttribute('href', URL_OK);
    expect(tab).toHaveAttribute('target', '_blank');
    expect(tab.getAttribute('rel')).toContain('noopener');
    expect(screen.queryByRole('button', { name: /código|code/i })).toBeNull();
  });

  it('menú de páginas: sale con 2 o más páginas, abre la elegida en el marco y no sale con una sola', async () => {
    vi.spyOn(platformService, 'staticPreview').mockResolvedValue({ available: true, url: URL_OK, isolated: true });
    const pages = vi.spyOn(platformService, 'staticPages').mockResolvedValue(['index.html', 'admin.html', 'tienda/index.html']);
    render(<StaticSitePreview {...props()} />);
    const frame = await screen.findByTestId('static-frame');
    expect(screen.queryByRole('button', { name: 'Página del sitio' })).toBeNull();            // aún no cargó el sitio
    fireEvent.load(frame);
    const menu = await screen.findByRole('button', { name: 'Página del sitio' });
    expect(menu).toHaveTextContent('/');
    fireEvent.click(menu);
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('data-value'))).toEqual(['/', '/admin.html', '/tienda/']);
    fireEvent.click(screen.getByRole('option', { name: '/admin.html' }));
    expect(screen.getByTestId('static-frame')).toHaveAttribute('src', `${URL_OK}admin.html`);
    expect(screen.getByRole('button', { name: 'Página del sitio' })).toHaveTextContent('/admin.html');
    fireEvent.load(screen.getByTestId('static-frame'));
    expect(pages).toHaveBeenCalledWith('p1');
    pages.mockResolvedValue(['index.html']);
    fireEvent.load(screen.getByTestId('static-frame'));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: 'Página del sitio' })).toBeNull();            // con una sola página no hay a dónde ir
  });
});
