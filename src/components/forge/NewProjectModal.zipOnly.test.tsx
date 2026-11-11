import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// A4 (2026-11-11): con la bandera de importación ENCENDIDA todo proyecto nuevo nace de un zip (sin pestañas, sin campo de pedido, sin material
// de marca); APAGADA, o sin `onImported`, el modal es el de siempre.
const { insertSingle, createFromGroup, readZip, uploadSite, abortSite, cached, enabled } = vi.hoisted(() => ({
  insertSingle: vi.fn(async () => ({ data: { id: 'suelto' }, error: null })),
  createFromGroup: vi.fn(),
  readZip: vi.fn(),
  uploadSite: vi.fn(async () => {}),
  abortSite: vi.fn(async () => {}),
  cached: vi.fn(),
  enabled: vi.fn(),
}));
const insertSpy = vi.hoisted(() => vi.fn());

vi.mock('@/services/SupabaseService', () => ({
  SupabaseService: {
    getInstance: () => ({
      client: {
        auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
        from: () => ({ insert: (row: unknown) => { insertSpy(row); return { select: () => ({ single: insertSingle }) }; } }),
      },
    }),
  },
}));
vi.mock('@/services/data/supabaseData', () => ({ createForgeProjectFromGroup: createFromGroup }));
vi.mock('@/services/DesignContextService', () => ({ decideBusinessTypes: async () => null }));
vi.mock('@/services/PlatformService', () => ({ platformService: { uploadAsset: vi.fn(), staticImportEnabledCached: cached, staticImportEnabled: enabled } }));
vi.mock('@/services/StaticImportService', () => ({ readStaticZip: readZip, uploadStaticSite: uploadSite, abortStaticImport: abortSite }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import NewProjectModal from './NewProjectModal';
import { setForgeLang } from '@/i18n/forge/lang';

const plan = { zip: {}, files: [{ path: 'index.html', zipName: 'x/index.html', size: 10 }], discarded: [], totalBytes: 10 };
const zipFile = new File(['zip'], 'sitio.zip', { type: 'application/zip' });
const pickZip = async () => {
  fireEvent.change(screen.getByTestId('zip-input'), { target: { files: [zipFile] } });
  await screen.findByTestId('zip-summary');
};

describe('NewProjectModal · A4 (bandera encendida: todo nace de un zip)', () => {
  beforeEach(() => {
    setForgeLang('es');
    vi.clearAllMocks();
    readZip.mockResolvedValue({ ok: true, plan });
    enabled.mockResolvedValue(true);
  });

  it('bandera encendida: pide nombre + zip y NO hay pestañas, campo de pedido ni material de marca', () => {
    cached.mockReturnValue(true);
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} onImported={() => {}} />);
    expect(screen.getByTestId('zip-section')).toBeInTheDocument();
    expect(document.getElementById('new-project-name')).toBeInTheDocument();
    expect(document.querySelector('textarea')).toBeNull();                      // sin pedido
    expect(screen.queryByTestId('material-section')).toBeNull();                // sin material de marca
    expect(screen.queryByTestId('material-input')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();                               // sin pestañas «Generar con IA / Subir zip»
    expect(screen.queryByRole('button', { name: /Empezar a construir/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Importar sitio/ })).toBeDisabled();   // sin nombre ni zip todavía
  });

  it('si aún no se conocía la bandera, el modal arranca como siempre y se cambia a zip cuando el servidor la confirma', async () => {
    cached.mockReturnValue(null);
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} onImported={() => {}} />);
    expect(await screen.findByTestId('zip-section')).toBeInTheDocument();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('bandera apagada: idéntico a antes (pedido, material, «Empezar a construir», sin zip)', async () => {
    cached.mockReturnValue(false);
    enabled.mockResolvedValue(false);
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} onImported={() => {}} />);
    await waitFor(() => expect(enabled).toHaveBeenCalled());
    expect(document.querySelector('textarea')).not.toBeNull();
    expect(screen.getByTestId('material-section')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Empezar a construir/ })).toBeInTheDocument();
    expect(screen.queryByTestId('zip-section')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('sin onImported (quien abre el modal no soporta zips) el modal es el de siempre aunque la bandera esté encendida', () => {
    cached.mockReturnValue(true);
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} />);
    expect(document.querySelector('textarea')).not.toBeNull();
    expect(screen.queryByTestId('zip-section')).toBeNull();
    expect(enabled).not.toHaveBeenCalled();
  });

  it('crear: valida el zip, crea el proyecto SIN pedido, sube y avisa; no usa el flujo de generación', async () => {
    cached.mockReturnValue(true);
    const onImported = vi.fn();
    const onCreated = vi.fn();
    render(<NewProjectModal onClose={() => {}} onCreated={onCreated} onImported={onImported} />);
    fireEvent.change(document.getElementById('new-project-name') as HTMLInputElement, { target: { value: 'Tienda JUUL' } });
    await pickZip();
    fireEvent.click(screen.getByRole('button', { name: /Importar sitio/ }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith('suelto'));
    expect(insertSpy).toHaveBeenCalledWith({ user_id: 'u1', name: 'Tienda JUUL', initial_prompt: '' });
    expect(uploadSite).toHaveBeenCalledTimes(1);
    expect(onCreated).not.toHaveBeenCalled();                                   // nada de generación por prompt
  });

  it('desde el CRM: el proyecto lo crea la base ligado al grupo (con su cuota), sin insert suelto', async () => {
    cached.mockReturnValue(true);
    createFromGroup.mockResolvedValue({ id: 'fp1' });
    const onImported = vi.fn();
    const crm = { groupId: 'g1', name: 'Luna SA', files: [] as File[] };
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} onImported={onImported} crm={crm} />);
    expect((document.getElementById('new-project-name') as HTMLInputElement).value).toBe('Luna SA');
    expect(document.querySelector('textarea')).toBeNull();
    await pickZip();
    fireEvent.click(screen.getByRole('button', { name: /Importar sitio/ }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith('fp1'));
    expect(createFromGroup).toHaveBeenCalledWith('g1', 'Luna SA', '');
    expect(insertSpy).not.toHaveBeenCalled();
    expect(uploadSite.mock.calls[0][0]).toBe('fp1');
  });

  it('zip inválido: error claro y no se crea nada', async () => {
    cached.mockReturnValue(true);
    readZip.mockResolvedValue({ ok: false, error: 'El zip no trae index.html en la raíz.' });
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} onImported={() => {}} />);
    fireEvent.change(screen.getByTestId('zip-input'), { target: { files: [zipFile] } });
    expect(await screen.findByTestId('zip-error')).toHaveTextContent('index.html');
    expect(insertSpy).not.toHaveBeenCalled();
    expect(createFromGroup).not.toHaveBeenCalled();
  });
});
