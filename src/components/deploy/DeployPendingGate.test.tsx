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

  it('K3b-7: borradores y afirmaciones sin evidencia → en el aviso, con Revisarlos', async () => {
    setForgeLang('es');
    sessionStorage.clear();
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue(null as never);
    vi.spyOn(platformService, 'getFavicon').mockResolvedValue(null as never);
    const deploy = vi.spyOn(platformService, 'deployProject').mockResolvedValue({ url: 'https://pan.vercel.app' } as never);
    const onReviewDrafts = vi.fn();
    const files = new Map([
      ...siteDataFiles(buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' })),
      ['src/data/breads.ts', "export const breads = [\n  { name: 'Pan Rústico', description: 'Hogaza.' },\n  { name: 'Concha', description: 'Dulce.' },\n];"],
      ['src/components/sections/BreadsSection.tsx', "import { breads } from '@/data/breads';\nexport const BreadsSection = () => (<section><h2>Nuestros panes</h2>{breads.map((b) => <p>{b.name}</p>)}<p>Sin conservadores.</p></section>);"],
    ]);
    render(<DeployManager files={files} projectId="p" onReviewDrafts={onReviewDrafts} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.getByText('«Nuestros panes» (2 productos de ejemplo) es un borrador: revisa que sea cierto y modifícalo desde el chat antes de publicar.')).toBeInTheDocument();
    expect(screen.getByText('Tu sitio afirma cosas que no nos dijiste: "sin conservadores". Revísalas antes de publicar.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revisarlos' }));
    expect(onReviewDrafts).toHaveBeenCalled();
    expect(deploy).not.toHaveBeenCalled();
  });

  it('proyecto viejo con datos de ejemplo → aviso con Cancelar', async () => {
    const { deploy } = setup(new Map([['src/components/Footer.tsx', '<p>hello@example.com</p>']]));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.getByText(/parece tener datos de ejemplo: hello@example\.com/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText(/datos de ejemplo/)).toBeNull();
    expect(deploy).not.toHaveBeenCalled();
  });

  it('la última generación no pudo revisar los tipos → Publicar lo avisa (nunca en silencio)', async () => {
    const { deploy } = setup(new Map([['src/App.tsx', 'export default () => null;']]));
    sessionStorage.setItem('wyrd_types_unchecked:p', '1');
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.getByText('No pude revisar los tipos de tu código: si algo está mal, aparecerá al publicar.')).toBeInTheDocument();
    expect(deploy).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Publicar de todas formas' }));
    expect(deploy).toHaveBeenCalledTimes(1);
  });

  it('sin nada que avisar → publica directo', async () => {
    const { deploy } = setup(new Map([['src/App.tsx', 'export default () => null;']]));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(deploy).toHaveBeenCalledTimes(1);
  });
});
