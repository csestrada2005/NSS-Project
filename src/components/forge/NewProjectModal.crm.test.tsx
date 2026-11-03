import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// «Crear en Forge» bloque 2 (2026-11-03): desde el CRM el proyecto lo crea la base (ya ligado) y el nombre y los archivos vienen prellenados.
const { insertSingle, createFromGroup, uploadAsset } = vi.hoisted(() => ({
  insertSingle: vi.fn(async () => ({ data: { id: 'suelto' }, error: null })),
  createFromGroup: vi.fn(),
  uploadAsset: vi.fn(),
}));

vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        auth: { getUser: async () => ({ data: { user: { id: 'dev1' } } }) },
        from: () => ({ insert: () => ({ select: () => ({ single: insertSingle }) }) }),
      },
    }),
  },
}));
vi.mock('@/services/data/supabaseData', () => ({ createForgeProjectFromGroup: createFromGroup }));
vi.mock('@/services/DesignContextService', () => ({ decideBusinessTypes: async () => null }));
vi.mock('@/services/PlatformService', () => ({ platformService: { uploadAsset } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import NewProjectModal from './NewProjectModal';
import { setForgeLang } from '@/i18n/forge/lang';

const crm = { groupId: 'g1', name: 'Luna SA', files: [new File(['%PDF-1.4 x'], 'manual.pdf', { type: 'application/pdf' })] };
const start = () => fireEvent.click(screen.getByRole('button', { name: /Empezar a construir/ }));
const write = (text: string) => fireEvent.change(document.querySelector('textarea') as HTMLTextAreaElement, { target: { value: text } });

describe('NewProjectModal · desde el CRM', () => {
  beforeEach(() => {
    setForgeLang('es');
    vi.clearAllMocks();
    uploadAsset.mockResolvedValue({ id: 'a1', kind: 'document' });
  });

  it('nombre y archivos del cliente vienen prellenados', () => {
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} crm={crm} />);
    expect((document.getElementById('new-project-name') as HTMLInputElement).value).toBe('Luna SA');
    expect(screen.getByText(/manual\.pdf/)).toBeInTheDocument();
  });

  it('crear usa la base con el grupo (NO el insert suelto) y sube el material al proyecto nuevo', async () => {
    createFromGroup.mockResolvedValue({ id: 'fp1' });
    const onCreated = vi.fn();
    render(<NewProjectModal onClose={() => {}} onCreated={onCreated} crm={crm} />);
    write('Un sitio de reservas');
    start();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(createFromGroup).toHaveBeenCalledWith('g1', 'Luna SA', 'Un sitio de reservas');
    expect(insertSingle).not.toHaveBeenCalled();
    expect(uploadAsset.mock.calls[0][0]).toBe('fp1');
    expect(onCreated.mock.calls[0][0]).toBe('fp1');
  });

  it('si el grupo ya tenía proyecto lo dice y no sigue', async () => {
    createFromGroup.mockResolvedValue({ error: 'ALREADY_LINKED' });
    const onCreated = vi.fn();
    render(<NewProjectModal onClose={() => {}} onCreated={onCreated} crm={crm} />);
    write('Un sitio');
    start();
    expect(await screen.findByText('Este cliente ya tiene un proyecto en Wyrd.')).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('sin crm funciona como siempre (insert directo)', async () => {
    const onCreated = vi.fn();
    render(<NewProjectModal onClose={() => {}} onCreated={onCreated} />);
    fireEvent.change(document.getElementById('new-project-name') as HTMLInputElement, { target: { value: 'Libre' } });
    write('Algo');
    start();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(insertSingle).toHaveBeenCalled();
    expect(createFromGroup).not.toHaveBeenCalled();
  });
});
