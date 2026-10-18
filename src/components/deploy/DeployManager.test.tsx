import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DeployManager } from './DeployManager';
import { platformService } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';
import { isTypeFixRequest } from '@/utils/laneRouting';

// "Arreglar ahora" desde Publicar (2026-09-30): el arreglo corre en la misma
// pestaña y, si cambió archivos, se vuelve a publicar CON LOS ARCHIVOS NUEVOS.
// H (2026-10-18): el primer intento lo hace Publicar solo, sin mostrar error.

const typeErrors = [{ file: 'src/A.tsx', line: 3, column: 5, code: 2339, message: "Property 'x' does not exist." }];

const neverDeployed = () =>
  vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue({ url: null, lastDeployedAt: null, status: 'never' });

describe('DeployManager — arreglar y volver a publicar', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('error de tipos de Vercel → se arregla solo y republica con los archivos nuevos', async () => {
    setForgeLang('es');
    neverDeployed();
    const deploy = vi.spyOn(platformService, 'deployProject')
      .mockResolvedValueOnce({ error: 'typecheck', typeErrors, inspectorUrl: 'https://vercel.com/log' })
      .mockResolvedValueOnce({ url: 'https://nebu-p.vercel.app' });

    let rerenderWith: (files: Map<string, string>) => void = () => {};
    const onFix = vi.fn(async (prompt: string, onProgress: (p: { step: number; total: number; summary?: string }) => void) => {
      expect(isTypeFixRequest(prompt)).toBe(true);
      onProgress({ step: 1, total: 1, summary: 'Corrige A' });
      rerenderWith(new Map([['src/A.tsx', 'arreglado']])); // el editor recibe el arreglo
      return { success: true, changed: 1 };
    });

    const ui = (files: Map<string, string>) => <DeployManager files={files} projectId="p" onFixTypeErrors={onFix} />;
    const { rerender } = render(ui(new Map([['src/A.tsx', 'roto']])));
    rerenderWith = (files) => rerender(ui(files));

    await userEvent.click(await screen.findByRole('button', { name: /Publicar/ }));
    await waitFor(() => expect(deploy).toHaveBeenCalledTimes(2));
    // Sólo el admin tiene acceso a Vercel: no se ofrece el enlace a su log.
    expect(screen.queryByRole('link', { name: /Ver el log de Vercel/ })).toBeNull();
    expect(onFix).toHaveBeenCalledTimes(1);
    expect(deploy.mock.calls[1][1]).toEqual({ 'src/A.tsx': 'arreglado' });
    expect(await screen.findByText('¡Publicado correctamente!')).toBeInTheDocument();
  });

  it('si el arreglo no cambió nada, no republica y deja los errores en "Ver detalles técnicos"', async () => {
    setForgeLang('es');
    neverDeployed();
    const deploy = vi.spyOn(platformService, 'deployProject')
      .mockResolvedValueOnce({ error: 'typecheck', typeErrors, inspectorUrl: null });
    const onFix = vi.fn(async () => ({ success: true, changed: 0 }));
    render(<DeployManager files={new Map([['src/A.tsx', 'roto']])} projectId="p" onFixTypeErrors={onFix} />);

    await userEvent.click(await screen.findByRole('button', { name: /Publicar/ }));
    // El intento automático no cambió nada: mensaje amable, sin volver a publicar.
    expect(await screen.findByText(/queda un detalle técnico en el código que no pude arreglar solo/)).toBeInTheDocument();
    expect(onFix).toHaveBeenCalledTimes(1);
    expect(deploy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/src\/A\.tsx:3/)).toBeInTheDocument();
    // "Arreglar ahora" a mano tampoco cambia nada.
    await userEvent.click(screen.getByRole('button', { name: /Arreglar ahora/ }));
    expect(await screen.findByText(/No pude arreglar ese detalle esta vez/)).toBeInTheDocument();
    expect(onFix).toHaveBeenCalledTimes(2);
    expect(deploy).toHaveBeenCalledTimes(1);
  });

  it('un proyecto ya publicado muestra su URL y "Actualizar" publica los cambios en la misma', async () => {
    setForgeLang('es');
    const url = 'https://nebu-p.vercel.app';
    vi.spyOn(platformService, 'getDeploymentStatus')
      .mockResolvedValue({ url, lastDeployedAt: new Date(Date.now() - 5 * 60000).toISOString(), status: 'deployed' });
    const deploy = vi.spyOn(platformService, 'deployProject').mockResolvedValue({ url });
    render(<DeployManager files={new Map([['src/A.tsx', 'cambio nuevo']])} projectId="p" />);

    expect(await screen.findByText(url)).toBeInTheDocument();
    expect(screen.getByText(/Última publicación: hace 5 min/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Actualizar/ }));
    await waitFor(() => expect(deploy).toHaveBeenCalledTimes(1));
    expect(deploy.mock.calls[0][1]).toEqual({ 'src/A.tsx': 'cambio nuevo' });
    expect(await screen.findByText('¡Publicado correctamente!')).toBeInTheDocument();
  });

  it('mientras no sabe si ya se publicó dice "Revisando…", nunca "Publicar"; al reabrir, "Actualizar" al instante', async () => {
    setForgeLang('es');
    const url = 'https://nebu-p.vercel.app';
    let answer: (v: { url: string; lastDeployedAt: string; status: string }) => void = () => {};
    const status = vi.spyOn(platformService, 'getDeploymentStatus')
      .mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const first = render(<DeployManager files={new Map()} projectId="p" />);

    const checking = screen.getByRole('button', { name: /Revisando/ });
    expect(checking).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Publicar$/ })).toBeNull();
    answer({ url, lastDeployedAt: new Date().toISOString(), status: 'deployed' });
    expect(await screen.findByRole('button', { name: /Actualizar/ })).toBeEnabled();
    first.unmount();

    // Segunda vez en la sesión: el servidor aún no contesta, pero ya se sabe.
    status.mockImplementation(() => new Promise(() => {}));
    render(<DeployManager files={new Map()} projectId="p" />);
    expect(screen.getByRole('button', { name: /Actualizar/ })).toBeEnabled();
    expect(screen.getByText(url)).toBeInTheDocument();
  });

  it('un proyecto nunca publicado pasa de "Revisando…" a "Publicar"', async () => {
    setForgeLang('es');
    neverDeployed();
    render(<DeployManager files={new Map()} projectId="nuevo" />);
    expect(screen.getByRole('button', { name: /Revisando/ })).toBeDisabled();
    expect(await screen.findByRole('button', { name: /Publicar/ })).toBeEnabled();
  });
});

// Agente de seguridad — S3 (2026-10-01): lo grave bloquea la publicación.
describe('DeployManager — bloqueo por seguridad', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('muestra los problemas graves, guarda el resultado y "Ir a Seguridad" abre la pestaña', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue({ url: null, lastDeployedAt: null, status: 'never' });
    vi.spyOn(platformService, 'deployProject').mockResolvedValue({
      error: 'security',
      database: 'checked',
      checkedAt: '2026-10-01T15:00:00.000Z',
      findings: [
        { severity: 'grave', kind: 'public_pii_read', table: 'newsletter_subscribers', policy: 'p', columns: ['email'] },
        { severity: 'aviso', kind: 'edge_no_caller_check', path: 'supabase/functions/x/index.ts' },
      ],
    });
    const onOpenSecurity = vi.fn();
    render(<DeployManager files={new Map([['src/A.tsx', 'x']])} projectId="p" onOpenSecurity={onOpenSecurity} />);
    await userEvent.click(await screen.findByRole('button', { name: /Publicar/ }));
    expect(await screen.findByText(/Publicación bloqueada por seguridad: 1 problemas graves/)).toBeInTheDocument();
    expect(screen.getByText(/Cualquiera puede leer datos personales de "newsletter_subscribers" \(email\)/)).toBeInTheDocument();
    expect(screen.queryByText(/no verifica quién la llama/)).toBeNull();
    expect(JSON.parse(localStorage.getItem('wyrd_security:p') ?? '{}').result.findings).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: /Ir a Seguridad/ }));
    expect(onOpenSecurity).toHaveBeenCalledTimes(1);
  });
});
