import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DeployManager } from './DeployManager';
import { platformService } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';
import { buildSiteData, siteDataFiles } from '@/utils/siteData.js';

// K3-5 (2026-10-17): con datos pendientes, Publicar avisa primero; sólo avisa.
describe('DeployManager — aviso de datos pendientes', () => {
  afterEach(() => vi.restoreAllMocks());

  const setup = (files: Map<string, string>) => {
    setForgeLang('es');
    sessionStorage.clear(); // "Actualizar" de la prueba anterior
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue(null as never);
    vi.spyOn(platformService, 'getFavicon').mockResolvedValue(null as never);
    const deploy = vi.spyOn(platformService, 'deployProject').mockResolvedValue({ url: 'https://pan.vercel.app' } as never);
    const onOpenBusinessData = vi.fn();
    render(<DeployManager files={files} projectId="p" onOpenBusinessData={onOpenBusinessData} />);
    return { deploy, onOpenBusinessData };
  };

  it('pendientes → aviso con Llenarlos / Publicar de todas formas; no publica sin confirmar', async () => {
    const { deploy, onOpenBusinessData } = setup(siteDataFiles(buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' })));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.getByText(/Tu sitio tiene 7 datos pendientes: teléfono, WhatsApp, correo, dirección, horario, redes sociales y logo\./)).toBeInTheDocument();
    expect(deploy).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Llenarlos' }));
    expect(onOpenBusinessData).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Publicar de todas formas' }));
    expect(deploy).toHaveBeenCalledTimes(1);
  });

  it('WhatsApp sin país → "país" aparece por su nombre en el aviso, con por qué importa', async () => {
    setup(siteDataFiles({ ...buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' }), whatsapp: '222 123 4567' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.getByText(/pendientes: teléfono, país, correo/)).toBeInTheDocument();
    expect(screen.getByText('Sin tu país, los botones de WhatsApp no tienen enlace.')).toBeInTheDocument();
  });

  it('proyecto viejo con datos de ejemplo → aviso con Cancelar', async () => {
    const { deploy } = setup(new Map([['src/components/Footer.tsx', '<p>hello@example.com</p>']]));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.getByText(/parece tener datos de ejemplo: hello@example\.com/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText(/datos de ejemplo/)).toBeNull();
    expect(deploy).not.toHaveBeenCalled();
  });

  it('sin nada que avisar → publica directo', async () => {
    const { deploy } = setup(new Map([['src/App.tsx', 'export default () => null;']]));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(deploy).toHaveBeenCalledTimes(1);
  });
});
