import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DeployManager } from './DeployManager';
import { platformService, type SiteAudit } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';

// W3: en un sitio importado, Publicar revisa primero el sitio.
describe('DeployManager — revisión antes de publicar (W3)', () => {
  afterEach(() => vi.restoreAllMocks());

  const DIRTY: SiteAudit = {
    findings: [
      { tipo: 'pendiente', gravedad: 'antes', donde: 'index.html', detalle: '[PENDIENTE: horario]' },
      { tipo: 'enlace_roto', gravedad: 'antes', donde: 'index.html', detalle: 'borrada.html' },
      { tipo: 'imagen_grande', gravedad: 'espera', donde: 'img/foto.jpg', detalle: '2.0 MB · 3200 px' },
    ],
    peso: { total: 3 * 1024 * 1024, inicio: 2 * 1024 * 1024 },
  };
  const setup = (report: SiteAudit) => {
    setForgeLang('es');
    sessionStorage.clear();
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue(null as never);
    vi.spyOn(platformService, 'getFavicon').mockResolvedValue(null as never);
    const audit = vi.spyOn(platformService, 'auditSite').mockResolvedValue(report);
    const deploy = vi.spyOn(platformService, 'deployProject').mockResolvedValue({ url: 'https://pan.vercel.app' } as never);
    const draft = vi.fn();
    render(<DeployManager files={new Map()} projectId="p" isStatic onDraftInChat={draft} />);
    return { audit, deploy, draft };
  };

  it('con hallazgos: informe agrupado, no publica hasta «Publicar de todos modos»', async () => {
    const { deploy } = setup(DIRTY);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Arréglalo antes')).toBeInTheDocument();
    expect(screen.getByText('index.html: texto de relleno visible «[PENDIENTE: horario]».')).toBeInTheDocument();
    expect(screen.getByText('index.html: enlace roto a «borrada.html» (ese archivo no existe).')).toBeInTheDocument();
    expect(screen.getByText('Puede esperar')).toBeInTheDocument();
    expect(screen.getByText(/img\/foto\.jpg: foto pesada o muy ancha \(2\.0 MB · 3200 px\)/)).toBeInTheDocument();
    expect(deploy).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Publicar de todos modos' }));
    expect(deploy).toHaveBeenCalledTimes(1);
  });

  it('«Arreglar con el chat» entrega el texto (no publica ni envía nada)', async () => {
    const { deploy, draft } = setup(DIRTY);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Arreglar con el chat' }));
    expect(draft).toHaveBeenCalledTimes(1);
    const text = draft.mock.calls[0][0] as string;
    expect(text).toMatch(/^Revisión antes de publicar\./);
    expect(text).toContain('- index.html: texto de relleno visible «[PENDIENTE: horario]».');
    expect(text).toContain('- img/foto.jpg: foto pesada');
    expect(deploy).not.toHaveBeenCalled();
  });

  it('sitio limpio: publica directo, sin informe', async () => {
    const { deploy } = setup({ findings: [], peso: { total: 1000, inicio: 500 } });
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    await vi.waitFor(() => expect(deploy).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('site-audit')).toBeNull();
  });

  it('«Revisar sitio» abre el informe sin publicar; limpio = una línea', async () => {
    const { deploy } = setup({ findings: [], peso: { total: 1000, inicio: 500 } });
    await userEvent.click(await screen.findByRole('button', { name: 'Revisar sitio' }));
    expect(await screen.findByTestId('site-audit-clean')).toHaveTextContent('Todo bien');
    expect(deploy).not.toHaveBeenCalled();
  });

  it('si la revisión falla, Publicar sigue como siempre', async () => {
    const { audit, deploy } = setup(DIRTY);
    audit.mockRejectedValue(new Error('audit 500'));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    await vi.waitFor(() => expect(deploy).toHaveBeenCalledTimes(1));
  });
});
