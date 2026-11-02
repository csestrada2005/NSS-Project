import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getContentItems: vi.fn(), createContentItem: vi.fn(), updateContentItem: vi.fn(), deleteContentItem: vi.fn(), getContentImageUrl: vi.fn(),
  CONTENT_IMAGE_TYPES: ['image/png', 'image/jpeg'], CONTENT_MAX_IMAGES: 10, CLIENT_FILE_MAX_BYTES: 10 * 1024 * 1024,
}));
const auth = vi.hoisted(() => ({ role: 'marketing' }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, profile: { role: auth.role } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import ContentPage from './ContentPage';

const item = (o: object) => ({ id: 'i1', kind: 'idea', title: 'Idea de reel', body: null, link: null, images: [], metrics: null, created_by: 'me', created_at: '2026-11-02T10:00:00Z', ...o });

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'marketing';
  svc.getContentItems.mockResolvedValue([item({}), item({ id: 'i2', kind: 'plan', title: 'Plan nov', created_by: 'otro' })]);
  svc.createContentItem.mockResolvedValue(true);
  svc.deleteContentItem.mockResolvedValue(true);
  svc.updateContentItem.mockResolvedValue(true);
  svc.getContentImageUrl.mockResolvedValue(null);
});

describe('ContentPage', () => {
  it('lista todo y el filtro por tipo funciona', async () => {
    render(<ContentPage />);
    expect(await screen.findByText('Idea de reel')).toBeTruthy();
    expect(screen.getByText('Plan nov')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
    expect(screen.queryByText('Idea de reel')).toBeNull();
  });

  it('marketing elige entre los 4 tipos; la diseñadora sólo «Idea»', async () => {
    render(<ContentPage />);
    const select = await screen.findByLabelText('Tipo');
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Carrusel', 'Plan', 'Idea', 'Ya publicado']);
  });

  it('la diseñadora sólo ve el tipo Idea', async () => {
    auth.role = 'disenadora';
    render(<ContentPage />);
    const select = await screen.findByLabelText('Tipo');
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Idea']);
  });

  it('guardar manda el tipo, título y el autor; un enlace no http se rechaza sin guardar', async () => {
    render(<ContentPage />);
    fireEvent.change(await screen.findByLabelText('Título'), { target: { value: 'Carrusel navidad' } });
    fireEvent.change(screen.getByLabelText('Enlace (https://…)'), { target: { value: 'javascript:x' } });
    fireEvent.click(screen.getByText('Guardar'));
    expect(svc.createContentItem).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Enlace (https://…)'), { target: { value: 'https://instagram.com/p/1' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.createContentItem).toHaveBeenCalledWith('me', { kind: 'carrusel', title: 'Carrusel navidad', body: null, link: 'https://instagram.com/p/1', metrics: null }, []));
  });

  it('si falla guardar avisa y no borra el texto', async () => {
    svc.createContentItem.mockResolvedValue(false);
    render(<ContentPage />);
    const title = await screen.findByLabelText('Título');
    fireEvent.change(title, { target: { value: 'No pierdas esto' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((title as HTMLInputElement).value).toBe('No pierdas esto');
  });

  it('sólo se puede borrar lo propio (el admin todo)', async () => {
    render(<ContentPage />);
    await screen.findByText('Idea de reel');
    expect(screen.getAllByText('Borrar')).toHaveLength(1);
  });

  it('editar: carga la entrada, guarda con updateContentItem (sin crear otra) y el tipo queda fijo', async () => {
    render(<ContentPage />);
    await screen.findByText('Idea de reel');
    window.scrollTo = vi.fn();
    fireEvent.click(screen.getByText('Editar'));
    const title = screen.getByLabelText('Título') as HTMLInputElement;
    expect(title.value).toBe('Idea de reel');
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(title, { target: { value: 'Idea de reel v2' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.updateContentItem).toHaveBeenCalledWith('i1', { title: 'Idea de reel v2', body: null, link: null, metrics: null }));
    expect(svc.createContentItem).not.toHaveBeenCalled();
    await waitFor(() => expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe(''));
  });

  it('una imagen de tipo no permitido se rechaza', async () => {
    render(<ContentPage />);
    const input = await screen.findByLabelText('Imágenes');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.exe', { type: 'application/x-msdownload' })] } });
    expect(toast.error).toHaveBeenCalled();
  });
});
