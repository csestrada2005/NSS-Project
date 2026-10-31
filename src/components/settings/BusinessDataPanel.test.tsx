import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BusinessDataPanel } from './BusinessDataPanel';
import { platformService } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';
import { buildSiteData, siteDataFiles, type SiteData } from '@/utils/siteData.js';

// Datos del negocio (K3, 2026-10-17): el dueño llena sus pendientes sin IA.
const files = (data?: Partial<SiteData>) =>
  siteDataFiles({ ...buildSiteData({ name: 'Pan de Casa', tagline: 'Pan de verdad', lang: 'es' }), ...data });
const section = (container: HTMLElement, id: string) => container.querySelector(`[data-section="${id}"]`) as HTMLElement;

describe('BusinessDataPanel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('K3-2: teléfono + "No aplica" en dirección y horario → onSave con eso, sin IA', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    // Pendientes primero; el nombre (ya lleno) al final.
    const ids = [...container.querySelectorAll('[data-section]')].map((el) => el.getAttribute('data-section'));
    // K4: Productos al final (proyecto nuevo, con catálogo); K5: Envío dentro de Productos.
    expect(ids).toEqual(['phone', 'whatsapp', 'email', 'address', 'hours', 'social', 'logo', 'name', 'privacy', 'products', 'currency', 'shipping']);
    await userEvent.type(within(section(container, 'phone')).getByPlaceholderText('222 123 4567'), '222 123 4567');
    await userEvent.click(within(section(container, 'address')).getByRole('checkbox', { name: 'No aplica' }));
    await userEvent.click(within(section(container, 'hours')).getByRole('checkbox', { name: 'No aplica' }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0] as SiteData;
    expect(saved.phone).toBe('222 123 4567');
    expect(saved.notApplicable).toEqual(['address', 'hours']);
    expect(await screen.findByText('Guardado. Ya aparece en tu vista previa.')).toBeInTheDocument();
  });

  it('el nombre no tiene "No aplica"; todo el contacto "No aplica" → aviso (pero deja guardar)', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    expect(within(section(container, 'name')).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/ninguna forma de contacto/)).toBeNull();
    for (const id of ['phone', 'whatsapp', 'email', 'address', 'social']) {
      await userEvent.click(within(section(container, id)).getByRole('checkbox', { name: 'No aplica' }));
    }
    expect(screen.getByText(/Tu sitio no tiene ninguna forma de contacto/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('"Es el mismo que mi teléfono" copia el número al WhatsApp', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    await userEvent.type(within(section(container, 'phone')).getByPlaceholderText('222 123 4567'), '33 1234 5678');
    await userEvent.click(within(section(container, 'whatsapp')).getByRole('checkbox', { name: 'Es el mismo que mi teléfono' }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((onSave.mock.calls[0][0] as SiteData).whatsapp).toBe('33 1234 5678');
  });

  it('"Mismo horario de lunes a viernes" (activo con el horario vacío): una fila para los cinco días', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    const hours = section(container, 'hours');
    const shortcut = within(hours).getByRole('checkbox', { name: 'Mismo horario de lunes a viernes' });
    expect(shortcut).toBeChecked();
    await userEvent.click(shortcut);
    expect(within(hours).getAllByRole('checkbox', { name: 'Cerrado' })).toHaveLength(7);
    await userEvent.click(shortcut);
    const closed = within(hours).getAllByRole('checkbox', { name: 'Cerrado' });
    expect(closed).toHaveLength(3); // Lunes a viernes, Sábado, Domingo
    await userEvent.click(closed[0]); // abre de lunes a viernes, 9:00–18:00 por defecto
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((onSave.mock.calls[0][0] as SiteData).hours).toEqual([{ days: 'Lunes a viernes', open: '9:00', close: '18:00' }]);
  });

  it('un teléfono inválido no deja guardar y dice por qué', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn();
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    await userEvent.type(within(section(container, 'phone')).getByPlaceholderText('222 123 4567'), '12345');
    expect(screen.getByText('Necesita al menos 7 dígitos.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  });

  it('logo: se puede subir ahí mismo (el botón de Archivos) o elegir una imagen ya subida', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([{
      id: 'a1', kind: 'image', public_url: 'https://x/logo.webp', mime_type: 'image/webp', size_bytes: 1, original_size: 1,
      original_name: 'logo.png', width: 100, height: 100, created_at: '2026-10-17T10:00:00Z',
    }]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    const logo = section(container, 'logo');
    expect(within(logo).getByRole('button', { name: 'Subir logo' })).toBeInTheDocument();
    await userEvent.click(await within(logo).findByTitle('logo.png'));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((onSave.mock.calls[0][0] as SiteData).logo).toBe('https://x/logo.webp');
  });

  it('proyecto viejo (sin site.json): explica que sus datos viven en el código', () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    render(<BusinessDataPanel files={new Map()} projectId="p" />);
    expect(screen.getByText(/es de antes de "Datos del negocio"/)).toBeInTheDocument();
  });

  it('horario con hora y sin días: "Falta: qué días abres"; guardar sin marcar ningún día lo deja pendiente', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files({ hours: [{ days: '', open: '9:00', close: '18:00' }] })} projectId="p" onSave={onSave} />);
    const hours = section(container, 'hours');
    expect(within(hours).getByText(/Falta: qué días abres/)).toBeInTheDocument();
    const [weekdays] = within(hours).getAllByRole('checkbox', { name: 'Cerrado' });
    expect(weekdays).toBeChecked(); // horas puestas, días cerrados: el dueño marca los que abre
    await userEvent.click(weekdays);
    await userEvent.click(weekdays); // vuelve a cerrar: ningún día abierto
    expect(within(hours).getByText(/Marca al menos un día abierto/)).toBeInTheDocument();
    // Abrir y volver a cerrar no es un cambio (2026-10-19): Guardar apagado, el horario sigue pendiente.
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('K3-7b: marcar lunes a viernes quita el pendiente y guarda "Lunes a viernes 9:00–18:00"', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files({ hours: [{ days: '', open: '9:00', close: '18:00' }] })} projectId="p" onSave={onSave} />);
    const hours = section(container, 'hours');
    await userEvent.click(within(hours).getAllByRole('checkbox', { name: 'Cerrado' })[0]);
    expect(within(hours).queryByText(/Falta: qué días abres/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((onSave.mock.calls[0][0] as SiteData).hours).toEqual([{ days: 'Lunes a viernes', open: '9:00', close: '18:00' }]);
  });

  it('WhatsApp sin país: "País" pendiente con nombre propio en la sección de WhatsApp; al llenarlo, desaparece', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const { container } = render(<BusinessDataPanel files={files({ whatsapp: '222 123 4567' })} projectId="p" onSave={vi.fn()} />);
    const country = container.querySelector('[data-field="wa-country"]') as HTMLElement;
    expect(within(country).getByText('País')).toBeInTheDocument();
    expect(within(country).getByText('Pendiente')).toBeInTheDocument();
    expect(within(country).getByText(/Falta tu país: sin él, tu WhatsApp no tiene enlace/)).toBeInTheDocument();
    // Se escribe completo: el campo no desaparece con "M" (aún no es un país).
    await userEvent.type(within(country).getByPlaceholderText('País'), 'México');
    expect(within(country).queryByText('Pendiente')).toBeNull();
    expect(within(country).queryByText(/Falta tu país|No reconozco/)).toBeNull();
    expect((within(section(container, 'address')).getByPlaceholderText('País') as HTMLInputElement).value).toBe('México');
  });

  it('país que no se reconoce → pide el número con +código (no "falta tu país")', () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const { container } = render(<BusinessDataPanel projectId="p" onSave={vi.fn()}
      files={files({ whatsapp: '0151 2345 6789', address: { street: null, city: null, country: 'Alemania' } })} />);
    expect(within(section(container, 'whatsapp')).getByText(/No reconozco el país "Alemania"/)).toBeInTheDocument();
    expect(within(section(container, 'whatsapp')).queryByText(/Falta tu país/)).toBeNull();
  });

  it('K4: productos sin IA — agregar, precio, categoría, quitar; sin catálogo (proyecto viejo) no aparece', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    const products = section(container, 'products');
    expect(within(products).getByText('Aún no hay productos: el sitio muestra productos de ejemplo.')).toBeInTheDocument();
    await userEvent.click(within(products).getByRole('button', { name: 'Agregar producto' }));
    await userEvent.click(within(products).getByRole('button', { name: 'Agregar producto' }));
    const names = within(products).getAllByRole('textbox', { name: 'Nombre' });
    await userEvent.type(names[0], 'Concha de vainilla');
    await userEvent.type(within(products).getAllByRole('textbox', { name: 'Precio (opcional)' })[0], '$15');
    await userEvent.type(within(products).getAllByRole('combobox', { name: 'Categoría (opcional, ej.: Pan dulce)' })[0], 'Pan dulce');
    await userEvent.type(names[1], 'Hogaza');
    expect(within(products).getByText('2 productos sin foto propia: llevan una foto ilustrativa.')).toBeInTheDocument();
    await userEvent.click(within(products).getAllByRole('button', { name: 'Quitar producto' })[1]);
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    const saved = onSave.mock.calls[0][0] as SiteData;
    expect(saved.products).toEqual([{ id: 'concha-de-vainilla', name: 'Concha de vainilla', description: null, price: 15, category: 'Pan dulce', photo: null }]);
    // Proyecto anterior a K4 (sin catalog.ts): sin sección de productos.
    const legacy = new Map([...files()].filter(([p]) => !p.startsWith('src/data/catalog')));
    const { container: c2 } = render(<BusinessDataPanel files={legacy} projectId="p" onSave={onSave} />);
    expect(c2.querySelector('[data-section="products"]')).toBeNull();
  });

  it('2026-10-19: 40 → 4 → 40 sin guardar no es un cambio (Guardar apagado, sin aviso)', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const { container } = render(<BusinessDataPanel files={files({ shipping: { cost: 40, freeFrom: null } } as Partial<SiteData>)} projectId="p" onSave={vi.fn()} />);
    const cost = within(section(container, 'shipping')).getAllByRole('textbox')[0] as HTMLInputElement;
    expect(cost.value).toBe('40');
    await userEvent.clear(cost);
    await userEvent.type(cost, '4');
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(false);
    await userEvent.type(cost, '0');
    expect(cost.value).toBe('40');
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

// 6E · E-A (cierre): el aviso de privacidad se sube como PDF (se hace público) o se pega como enlace.
describe('BusinessDataPanel — aviso de privacidad', () => {
  afterEach(() => vi.restoreAllMocks());
  const pdf = () => new File(['%PDF-1.4 aviso'], 'aviso.pdf', { type: 'application/pdf' });
  const asset = { id: 'a1', kind: 'document', public_url: '', mime_type: 'application/pdf', original_name: 'aviso.pdf' } as never;

  it('subir un PDF lo hace público y su dirección queda como aviso al guardar', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    vi.spyOn(platformService, 'uploadAsset').mockResolvedValue(asset);
    const visibility = vi.spyOn(platformService, 'setAssetVisibility').mockResolvedValue({ ...(asset as object), public_url: 'https://x.supabase.co/aviso.pdf' } as never);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={onSave} />);
    const input = section(container, 'privacy').querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('application/pdf');
    await userEvent.upload(input, pdf());
    await vi.waitFor(() => expect(visibility).toHaveBeenCalledWith('p', 'a1', 'public'));
    // La dirección llega después de que se resuelve el cambio de visibilidad: se espera a que aparezca (antes había una carrera).
    await vi.waitFor(() => expect((within(section(container, 'privacy')).getByLabelText('Aviso de privacidad') as HTMLInputElement).value).toBe('https://x.supabase.co/aviso.pdf'));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((onSave.mock.calls[0][0] as SiteData).privacyUrl).toBe('https://x.supabase.co/aviso.pdf');
  });

  it('si no se pudo hacer público, avisa y no deja una dirección vacía', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    vi.spyOn(platformService, 'uploadAsset').mockResolvedValue(asset);
    vi.spyOn(platformService, 'setAssetVisibility').mockRejectedValue(new Error('MOVE_FAILED'));
    const { container } = render(<BusinessDataPanel files={files()} projectId="p" onSave={vi.fn()} />);
    await userEvent.upload(section(container, 'privacy').querySelector('input[type="file"]') as HTMLInputElement, pdf());
    expect(await screen.findByText(/no pude hacerlo público/)).toBeInTheDocument();
    expect((within(section(container, 'privacy')).getByLabelText('Aviso de privacidad') as HTMLInputElement).value).toBe('');
  });

  it('pegar un enlace también vale, y Quitar lo deja vacío', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'listAssets').mockResolvedValue([]);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<BusinessDataPanel files={files({ privacyUrl: 'https://priority.mx/aviso' })} projectId="p" onSave={onSave} />);
    const box = within(section(container, 'privacy'));
    expect((box.getByLabelText('Aviso de privacidad') as HTMLInputElement).value).toBe('https://priority.mx/aviso');
    expect(box.getByRole('link', { name: 'Abrir' }).getAttribute('href')).toBe('https://priority.mx/aviso');
    await userEvent.click(box.getByRole('button', { name: 'Quitar' }));
    expect((box.getByLabelText('Aviso de privacidad') as HTMLInputElement).value).toBe('');
  });
});
