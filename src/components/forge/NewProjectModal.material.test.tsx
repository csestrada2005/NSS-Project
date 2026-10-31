import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// 6D-1 (2026-10-27): el paso 2 del asistente acepta el material de la marca (PDF e imágenes).
const { uploadAsset, insertSingle, toastError } = vi.hoisted(() => ({
  uploadAsset: vi.fn(),
  insertSingle: vi.fn(async () => ({ data: { id: 'p1' }, error: null })),
  toastError: vi.fn(),
}));

vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
        from: (table: string) => (table === 'forge_projects'
          ? { insert: () => ({ select: () => ({ single: insertSingle }) }) }
          : { select: async () => ({ data: [] }) }),
      },
    }),
  },
}));
vi.mock('@/services/DesignContextService', () => ({ decideBusinessTypes: async () => null }));
vi.mock('@/services/PlatformService', () => ({ platformService: { uploadAsset } }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

import NewProjectModal from './NewProjectModal';
import { setForgeLang } from '@/i18n/forge/lang';

const pdf = (name = 'manual.pdf') => new File(['%PDF-1.4 contenido'], name, { type: 'application/pdf' });
const asset = (id: string, name: string) => ({ id, kind: 'document', public_url: '', mime_type: 'application/pdf', size_bytes: 1, original_size: 1, original_name: name, width: null, height: null, created_at: '' });

function openStep2(onCreated = vi.fn()) {
  render(<NewProjectModal onClose={() => {}} onCreated={onCreated} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Priority' } });
  fireEvent.click(screen.getByRole('button', { name: /Siguiente/ }));
  return onCreated;
}
const pick = (...files: File[]) => fireEvent.change(screen.getByTestId('material-input'), { target: { files } });

describe('NewProjectModal — material de la marca', () => {
  beforeEach(() => {
    setForgeLang('es');
    uploadAsset.mockReset();
    toastError.mockReset();
  });

  it('el paso 2 ofrece adjuntar PDF o imágenes (opcional), y lo dice con claridad', () => {
    openStep2();
    expect(screen.getByTestId('material-section')).toHaveTextContent('Material de tu marca');
    expect(screen.getByTestId('material-section')).toHaveTextContent('gasta créditos');
    expect(screen.getByTestId('material-input')).toHaveAttribute('accept', expect.stringContaining('application/pdf'));
    expect(screen.getByTestId('material-input')).toHaveAttribute('multiple');
  });

  it('un PDF queda en la lista y se puede quitar; un archivo de diseño (.ai) se rechaza diciendo qué hacer', () => {
    openStep2();
    pick(pdf('manual.pdf'), new File(['x'], 'logo.ai', { type: 'application/postscript' }));
    expect(screen.getByText(/manual\.pdf/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('logo.ai');
    expect(screen.getByRole('alert')).toHaveTextContent('PNG o SVG');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar manual.pdf' }));
    expect(screen.queryByText(/manual\.pdf/)).not.toBeInTheDocument();
  });

  it('sin adjuntos: se crea como siempre — nada se sube y onCreated no trae material', async () => {
    const onCreated = openStep2();
    fireEvent.change(screen.getByPlaceholderText(/./, { selector: 'textarea' }), { target: { value: 'Seguros para familias' } });
    fireEvent.click(await screen.findByRole('button', { name: /Empezar a construir/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(uploadAsset).not.toHaveBeenCalled();
    const [id, name, prompt, hints, material] = onCreated.mock.calls[0];
    expect([id, name, prompt]).toEqual(['p1', 'Priority', 'Seguros para familias']);
    expect(hints.material).toBeUndefined();
    expect(material).toEqual([]);
  });

  it('con adjuntos: se suben al proyecto ya creado (en base64), y onCreated recibe los archivos y sus ids en los hints', async () => {
    uploadAsset.mockImplementation(async (_id: string, f: { name: string }) => asset(`a-${f.name}`, f.name));
    const onCreated = openStep2();
    pick(pdf('manual.pdf'), pdf('brief.pdf'));
    fireEvent.change(screen.getByPlaceholderText(/./, { selector: 'textarea' }), { target: { value: 'Seguros' } });
    fireEvent.click(await screen.findByRole('button', { name: /Empezar a construir/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(uploadAsset).toHaveBeenCalledTimes(2);
    const [projectId, file] = uploadAsset.mock.calls[0];
    expect(projectId).toBe('p1');
    expect(file).toMatchObject({ name: 'manual.pdf', type: 'application/pdf' });
    expect(atob(file.data)).toContain('%PDF-1.4');
    const [, , , hints, material] = onCreated.mock.calls[0];
    expect(material.map((a: { id: string }) => a.id)).toEqual(['a-manual.pdf', 'a-brief.pdf']);
    expect(hints.material).toEqual({ assetIds: ['a-manual.pdf', 'a-brief.pdf'] });
  });

  it('1d: ya no se pregunta por fotos propias; una imagen en el paso 2 marca hasMaterial, un PDF solo no', async () => {
    uploadAsset.mockImplementation(async (_id: string, f: { name: string }) => ({ ...asset(`a-${f.name}`, f.name), kind: f.name.endsWith('.png') ? 'image' : 'document' }));
    const onCreated = openStep2();
    pick(pdf('manual.pdf'), new File(['x'], 'foto.png', { type: 'image/png' }));
    fireEvent.change(screen.getByPlaceholderText(/./, { selector: 'textarea' }), { target: { value: 'Seguros' } });
    expect(screen.queryByText(/fotos o vídeo propios/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Empezar a construir/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(onCreated.mock.calls[0][3].positioning).toEqual({ hasMaterial: true });
  });

  it('un archivo que no sube NO frena el proyecto: se avisa cuál y sigue con los demás', async () => {
    uploadAsset.mockImplementation(async (_id: string, f: { name: string }) => {
      if (f.name === 'malo.pdf') throw new Error('boom');
      return asset(`a-${f.name}`, f.name);
    });
    const onCreated = openStep2();
    pick(pdf('bueno.pdf'), pdf('malo.pdf'));
    fireEvent.change(screen.getByPlaceholderText(/./, { selector: 'textarea' }), { target: { value: 'Seguros' } });
    fireEvent.click(await screen.findByRole('button', { name: /Empezar a construir/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('malo.pdf'));
    const [, , , hints, material] = onCreated.mock.calls[0];
    expect(material.map((a: { id: string }) => a.id)).toEqual(['a-bueno.pdf']);
    expect(hints.material).toEqual({ assetIds: ['a-bueno.pdf'] });
  });

  // 6D-Z/Z2: cada archivo trae su papel.
  it('Z2: un PDF queda fijo como «Documento (solo para leer)» y una imagen trae el desplegable con «Que Wyrd decida» por defecto', () => {
    openStep2();
    pick(pdf('manual.pdf'), new File(['x'], 'familia.png', { type: 'image/png' }));
    expect(screen.getByTestId('material-role-fixed')).toHaveTextContent('Documento (solo para leer)');
    expect(screen.getByRole('button', { name: 'Papel de familia.png' })).toHaveTextContent('Que Wyrd decida');
    expect(screen.queryByRole('button', { name: 'Papel de manual.pdf' })).toBeNull();
  });

  it('Z2: el papel elegido y la pista del archivo viajan en los hints; lo que se deja en «Que Wyrd decida» no se anota', async () => {
    uploadAsset.mockImplementation(async (_id: string, f: { name: string }) => ({ ...asset(`a-${f.name}`, f.name), kind: 'image', mime_type: 'image/png' }));
    const onCreated = openStep2();
    pick(new File(['x'], 'priority-logo.png', { type: 'image/png' }), new File(['y'], 'familia.png', { type: 'image/png' }));
    await userEvent.click(screen.getByRole('button', { name: 'Papel de priority-logo.png' }));
    await userEvent.click(screen.getByRole('option', { name: 'Logo' }));
    fireEvent.change(screen.getByPlaceholderText(/./, { selector: 'textarea' }), { target: { value: 'Seguros' } });
    fireEvent.click(screen.getByRole('button', { name: /Empezar a construir/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const material = onCreated.mock.calls[0][3].material;
    expect(material.choices).toEqual({ 'a-priority-logo.png': { role: 'logo', note: undefined } });
    expect(Object.keys(material.hints)).toEqual(['a-priority-logo.png', 'a-familia.png']);
    expect(material.hints['a-familia.png']).toContain('familia.png');
  });

  it('Z2: «Otro» pide escribir qué es', async () => {
    openStep2();
    pick(new File(['x'], 'foto.jpg', { type: 'image/jpeg' }));
    await userEvent.click(screen.getByRole('button', { name: 'Papel de foto.jpg' }));
    await userEvent.click(screen.getByRole('option', { name: 'Otro (escribe qué es)' }));
    expect(screen.getByPlaceholderText('¿Qué es?')).toBeInTheDocument();
  });
});
