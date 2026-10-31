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

  it('K3b-7: afirmaciones sin evidencia → en el aviso; los borradores ya no (2026-10-18)', async () => {
    setForgeLang('es');
    sessionStorage.clear();
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue(null as never);
    vi.spyOn(platformService, 'getFavicon').mockResolvedValue(null as never);
    const deploy = vi.spyOn(platformService, 'deployProject').mockResolvedValue({ url: 'https://pan.vercel.app' } as never);
    const files = new Map([
      ...siteDataFiles(buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' })),
      ['src/data/breads.ts', "export const breads = [\n  { name: 'Pan Rústico', description: 'Hogaza.' },\n  { name: 'Concha', description: 'Dulce.' },\n];"],
      ['src/components/sections/BreadsSection.tsx', "import { breads } from '@/data/breads';\nexport const BreadsSection = () => (<section><h2>Nuestros panes</h2>{breads.map((b) => <p>{b.name}</p>)}<p>Sin conservadores.</p></section>);"],
    ]);
    render(<DeployManager files={files} projectId="p" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.queryByText(/borrador/)).toBeNull();
    expect(screen.getByText('Tu sitio afirma cosas que no nos dijiste: "sin conservadores". Revísalas antes de publicar.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revisarlos' })).toBeNull();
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

  it('H: ya no hay aviso de "No pude revisar los tipos" (los revisa Vercel al publicar)', async () => {
    const { deploy } = setup(new Map([['src/App.tsx', 'export default () => null;']]));
    sessionStorage.setItem('wyrd_types_unchecked:p', '1'); // marca vieja de una sesión anterior: no cuenta
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.queryByText(/revisar los tipos/)).toBeNull();
    expect(deploy).toHaveBeenCalledTimes(1);
  });

  it('sin nada que avisar → publica directo', async () => {
    const { deploy } = setup(new Map([['src/App.tsx', 'export default () => null;']]));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(deploy).toHaveBeenCalledTimes(1);
  });
});

// H (2026-10-18, Samuel): un error de tipos al publicar se arregla solo UNA vez
// antes de mostrarle nada al usuario; si eso falla, el mensaje no suena a fallo.
describe('DeployManager — error de tipos al publicar', () => {
  afterEach(() => vi.restoreAllMocks());

  const typeError = { error: 'typecheck', typeErrors: [{ file: 'src/App.tsx', line: 3, code: 2322, message: "Type 'string' is not assignable to type 'number'." }] };

  const setup = (results: unknown[], fix = vi.fn().mockResolvedValue({ success: true, changed: 1 })) => {
    setForgeLang('es');
    sessionStorage.clear();
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue(null as never);
    vi.spyOn(platformService, 'getFavicon').mockResolvedValue(null as never);
    const deploy = vi.spyOn(platformService, 'deployProject');
    for (const r of results) deploy.mockResolvedValueOnce(r as never);
    render(<DeployManager files={new Map([['src/App.tsx', 'export default () => null;']])} projectId="p" onFixTypeErrors={fix} />);
    return { deploy, fix };
  };

  it('primer error → se arregla solo y se publica, sin mostrar error', async () => {
    const { deploy, fix } = setup([typeError, { url: 'https://pan.vercel.app' }]);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('https://pan.vercel.app')).toBeInTheDocument();
    expect(fix).toHaveBeenCalledTimes(1);
    expect(fix.mock.calls[0][0]).toMatch(/TS2322/);
    expect(deploy).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/no pude arreglar solo/)).toBeNull();
  });

  it('el arreglo automático no basta → UN solo intento, mensaje amable y "Arreglar ahora"', async () => {
    const { deploy, fix } = setup([typeError, typeError]);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText(/Tu sitio todavía no se publicó: queda un detalle técnico/)).toBeInTheDocument();
    expect(fix).toHaveBeenCalledTimes(1);
    expect(deploy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Ver detalles técnicos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Arreglar ahora' })).toBeInTheDocument();
  });

  it('el arreglo automático no cambia nada → mensaje amable, sin volver a publicar', async () => {
    const { deploy, fix } = setup([typeError], vi.fn().mockResolvedValue({ success: false, changed: 0 }));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText(/Tu sitio todavía no se publicó/)).toBeInTheDocument();
    expect(fix).toHaveBeenCalledTimes(1);
    expect(deploy).toHaveBeenCalledTimes(1);
  });
});

// 6E · E-A: un sitio que recoge datos de personas no se publica sin el aviso de privacidad del cliente.
describe('DeployManager — aviso de privacidad bloqueante', () => {
  afterEach(() => vi.restoreAllMocks());
  const filled = { ...buildSiteData({ name: 'Priority', tagline: 't', lang: 'es' }), phone: '5512345678', whatsapp: '5512345678', email: 'a@b.mx', address: { street: 'Calle 1', city: 'CDMX', country: 'México' }, hours: [{ days: 'Lun-Vie', open: '09:00', close: '18:00' }], social: { instagram: 'x' }, logo: '/l.png' };
  const withForm = (privacyUrl?: string) => new Map([
    ...siteDataFiles({ ...filled, ...(privacyUrl ? { privacyUrl } : {}) }),
    ['src/components/sections/Contact.tsx', 'export const Contact = () => <section><form /></section>;'],
  ]);

  it('sin aviso: se explica, no hay «Publicar de todas formas» y no se publica', async () => {
    setForgeLang('es');
    sessionStorage.clear();
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue(null as never);
    vi.spyOn(platformService, 'getFavicon').mockResolvedValue(null as never);
    const deploy = vi.spyOn(platformService, 'deployProject').mockResolvedValue({ url: 'https://x.vercel.app' } as never);
    const onOpenBusinessData = vi.fn();
    render(<DeployManager files={withForm()} projectId="p" onOpenBusinessData={onOpenBusinessData} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    expect(screen.getByTestId('privacy-block').textContent).toMatch(/falta tu aviso de privacidad/);
    expect(screen.queryByRole('button', { name: 'Publicar de todas formas' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Llenarlos' }));
    expect(onOpenBusinessData).toHaveBeenCalled();
    expect(deploy).not.toHaveBeenCalled();
  });

  it('con aviso: publica sin trabas', async () => {
    setForgeLang('es');
    sessionStorage.clear();
    vi.spyOn(platformService, 'getDeploymentStatus').mockResolvedValue(null as never);
    vi.spyOn(platformService, 'getFavicon').mockResolvedValue(null as never);
    const deploy = vi.spyOn(platformService, 'deployProject').mockResolvedValue({ url: 'https://x.vercel.app' } as never);
    render(<DeployManager files={withForm('https://priority.mx/aviso')} projectId="p" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }));
    await vi.waitFor(() => expect(deploy).toHaveBeenCalledTimes(1));
  });
});
