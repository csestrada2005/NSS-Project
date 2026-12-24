import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getPlan: vi.fn(), getMyGroups: vi.fn(), getProjectUpdates: vi.fn(), getClientPreview: vi.fn(), getChangeRequests: vi.fn(), addChangeRequest: vi.fn(), updateChangeRequest: vi.fn(), deleteChangeRequest: vi.fn(), deleteClientFile: vi.fn(),
  addClientLink: vi.fn(), uploadClientFile: vi.fn(), getClientFiles: vi.fn(), getClientFileUrl: vi.fn(),
  getTranscripts: vi.fn(), createTranscript: vi.fn(), updateTranscript: vi.fn(), deleteTranscript: vi.fn(), getTranscriptFileUrl: vi.fn(), getGroupPeople: vi.fn(),
  CLIENT_FILE_MAX_BYTES: 10 * 1024 * 1024, CLIENT_FILE_TYPES: ['application/pdf', 'image/png'],
}));
const plat = vi.hoisted(() => ({ staticClientConfig: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'cli' }, profile: { role: 'cliente' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));
vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer t' }) }) } }));

import ClientPortalPage from './ClientPortalPage';

beforeEach(() => {
  vi.clearAllMocks();
  svc.getPlan.mockResolvedValue(null);
  svc.getMyGroups.mockResolvedValue([{ id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'v1', created_at: '2026-11-02T09:00:00Z' }]);
  svc.getProjectUpdates.mockResolvedValue([{ id: 'u1', group_id: 'g1', author_id: 'dev', body: 'Portada lista', created_at: '2026-11-02T10:00:00Z' }]);
  svc.getClientPreview.mockResolvedValue({ html: '<html><body>hola</body></html>', published_at: '2026-11-02T10:30:00Z' });
  plat.staticClientConfig.mockResolvedValue({ enabled: true, previewHost: 'preview.test' });
  svc.getChangeRequests.mockResolvedValue([]);
  svc.addChangeRequest.mockResolvedValue(true);
  svc.addClientLink.mockResolvedValue(true);
  svc.uploadClientFile.mockResolvedValue(true);
  svc.getClientFiles.mockResolvedValue([]);
  svc.getTranscripts.mockResolvedValue([{ id: 't1', group_id: 'g1', title: 'Kickoff', call_date: '2026-11-01', body: 'hola', file_path: null, file_name: null, shared_with_client: true, uploaded_by: 'dev', created_at: '2026-11-01T10:00:00Z' }]);
});

describe('ClientPortalPage', () => {
  it('muestra la versión publicada en un iframe aislado (sin allow-same-origin)', async () => {
    render(<ClientPortalPage />);
    const frame = await screen.findByTitle('Sitio Luna');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-modals');
    expect(frame.getAttribute('srcdoc')).toContain('hola');
  });

  it('copia congelada de un sitio importado: sin marco, botón «Abrir sitio» a la dirección del servidor en pestaña nueva', async () => {
    svc.getClientPreview.mockResolvedValue({ html: '', published_at: '2026-11-02T10:30:00Z', site_token: 'a'.repeat(26) });
    render(<ClientPortalPage />);
    const link = await screen.findByRole('link', { name: 'Abrir sitio' });
    expect(link.getAttribute('href')).toBe(`https://${'a'.repeat(26)}.preview.test/`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.queryByTitle('Sitio Luna')).toBeNull();
    expect(screen.queryByText(/se vacía/)).toBeNull();
  });

  it('copia congelada pero el servidor no da el host: no inventa una dirección', async () => {
    plat.staticClientConfig.mockResolvedValue({ enabled: false, previewHost: null });
    svc.getClientPreview.mockResolvedValue({ html: '', published_at: '2026-11-02T10:30:00Z', site_token: 'a'.repeat(26) });
    render(<ClientPortalPage />);
    expect(await screen.findByText(/no está disponible por ahora/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Abrir sitio' })).toBeNull();
  });

  it('sin versión publicada avisa que aún no hay nada que revisar y no pinta iframe', async () => {
    svc.getClientPreview.mockResolvedValue(null);
    render(<ClientPortalPage />);
    expect(await screen.findByText(/Aún no hay versión para revisar/)).toBeTruthy();
    expect(screen.queryByTitle('Sitio Luna')).toBeNull();
  });

  it('el panel del cliente ya no muestra los transcripts de llamadas', async () => {
    render(<ClientPortalPage />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(screen.queryByText(/Transcripts de llamadas/)).toBeNull();
    expect(svc.getTranscripts).not.toHaveBeenCalled();
  });

  it('mientras llegan los cambios pedidos NO dice «vacío» (antes mentía unos segundos)', async () => {
    svc.getChangeRequests.mockReturnValue(new Promise(() => undefined));
    render(<ClientPortalPage />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(screen.queryByText(/Aún no has pedido cambios/)).toBeNull();
  });

  it('sin proyectos explica que aparecerá cuando arranque', async () => {
    svc.getMyGroups.mockResolvedValue([]);
    render(<ClientPortalPage />);
    expect(await screen.findByText(/Aún no tienes proyectos/)).toBeTruthy();
  });

  it('pedir un cambio manda el texto con su id; si falla avisa y no borra el texto', async () => {
    render(<ClientPortalPage />);
    const box = await screen.findByLabelText('Describe qué te gustaría cambiar…');
    fireEvent.change(box, { target: { value: 'Quiero otro logo' } });
    svc.addChangeRequest.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByText('Enviar petición'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((box as HTMLTextAreaElement).value).toBe('Quiero otro logo');
    fireEvent.click(screen.getByText('Enviar petición'));
    await waitFor(() => expect(svc.addChangeRequest).toHaveBeenLastCalledWith('g1', 'cli', 'Quiero otro logo'));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe(''));
  });



});

describe('ClientPortalPage: General y pestañas (CP1)', () => {
  const answer = (routes: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    return hit ? { ok: true, json: async () => hit[1] } : { ok: false, json: async () => ({}) };
  }));
  afterEach(() => vi.unstubAllGlobals());

  it('solo página: sin pestañas; la tarjeta de la página y su detalle debajo; ya no hay Avances, Archivos ni Mi plan', async () => {
    answer({});
    render(<ClientPortalPage />);
    expect(await screen.findByTestId('overview-page')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Secciones' })).toBeNull();
    expect(screen.queryByTestId('overview-shop')).toBeNull();
    expect(screen.queryByTestId('overview-box')).toBeNull();
    expect(screen.getByLabelText('Describe qué te gustaría cambiar…')).toBeTruthy();
    for (const gone of ['Avances', 'Archivos', 'Portada lista']) expect(screen.queryByText(gone)).toBeNull();
  });

  it('con tienda y almacén: 4 pestañas; General resume ventas de la semana e inventario bajo; cada tarjeta abre su pestaña', async () => {
    const now = new Date().toISOString();
    answer({
      '/shop/orders': { enabled: true, orders: [
        { number: 'W-2', createdAt: now, status: 'pagado', total: 720, items: [{ name: 'Gummy Pack', qty: 2 }], buyer: { name: 'Ana', city: null, state: null }, warehouse: { status: 'enviado' } },
        { number: 'W-1', createdAt: now, status: 'pendiente', total: 360, items: [{ name: 'Gummy Pack', qty: 1 }], buyer: { name: 'Beto', city: null, state: null }, warehouse: null },
      ] },
      '/biubox/inventory': { products: [{ sku: 'A', name: 'Gummy Pack', available_quantity: 8 }, { sku: 'B', name: 'Mix', available_quantity: 140 }] },
      '/biubox': { linked: true, connected: true },
    });
    render(<ClientPortalPage />);
    const shop = await screen.findByTestId('overview-shop');
    expect(shop.textContent).toMatch(/Esta semana vendiste \$720/);
    expect(shop.textContent).toMatch(/1 pedido pagado · 1 esperando pago/);
    const boxCard = await screen.findByTestId('overview-box');
    await waitFor(() => expect(boxCard.textContent).toMatch(/1 producto se está acabando.*Gummy Pack: quedan 8.*1 pedido enviado por el almacén/));
    expect(screen.getAllByRole('tab').map((b) => b.textContent)).toEqual(['General', 'Página', 'Tienda', 'Almacén']);
    fireEvent.click(screen.getByText('Ver mis ventas'));
    expect(await screen.findByTestId('client-sales')).toBeTruthy();
    expect(screen.queryByTestId('overview-shop')).toBeNull();
  });

  it('el almacén no responde: la tarjeta lo dice y el resto carga', async () => {
    answer({ '/shop/orders': { enabled: true, orders: [] }, '/biubox/inventory': undefined, '/biubox': { linked: true, connected: true } });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/biubox/inventory') ? { ok: false, json: async () => ({ error: 'busy' }) }
      : url.includes('/shop/orders') ? { ok: true, json: async () => ({ enabled: true, orders: [] }) }
      : url.includes('/biubox') ? { ok: true, json: async () => ({ linked: true, connected: true }) } : { ok: false, json: async () => ({}) }));
    render(<ClientPortalPage />);
    expect((await screen.findByTestId('overview-shop')).textContent).toMatch(/vendiste \$0\.00/);
    await waitFor(() => expect(screen.getByTestId('overview-box').textContent).toMatch(/El almacén no respondió/));
  });
});

describe('ClientPortalPage: corregir lo que el cliente mandó', () => {
  const mine = { id: 'r1', group_id: 'g1', author_id: 'cli', body: 'Cambia el logo', created_at: '2026-11-03T09:00:00Z', edited_at: null };

  it('el cliente edita su petición mientras no haya un avance posterior; queda «editada»', async () => {
    svc.getChangeRequests.mockResolvedValue([mine]);
    svc.updateChangeRequest.mockResolvedValue(true);
    render(<ClientPortalPage />);
    fireEvent.click(await screen.findByText('Editar'));
    const box = (await screen.findByDisplayValue('Cambia el logo')) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Cambia el logo a rojo' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.updateChangeRequest).toHaveBeenCalledWith('r1', 'Cambia el logo a rojo'));
    expect(toast.success).toHaveBeenCalledWith('Petición actualizada.');
  });

  it('con un avance publicado DESPUÉS de la petición ya no aparecen Editar ni Cancelar', async () => {
    svc.getChangeRequests.mockResolvedValue([{ ...mine, created_at: '2026-11-01T09:00:00Z' }]);   // el avance u1 es del 2-nov: es posterior
    render(<ClientPortalPage />);
    await screen.findByText('Cambia el logo');
    expect(screen.queryByText('Editar')).toBeNull();
    expect(screen.queryByText('Cancelar petición')).toBeNull();
  });

  it('cancelar pide confirmación; si dices que no, no pasa nada; si sí, se cancela', async () => {
    svc.getChangeRequests.mockResolvedValue([mine]);
    svc.deleteChangeRequest.mockResolvedValue(true);
    render(<ClientPortalPage />);
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(await screen.findByText('Cancelar petición'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(svc.deleteChangeRequest).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByText('Cancelar petición'));
    await waitFor(() => expect(svc.deleteChangeRequest).toHaveBeenCalledWith('r1'));
  });

  it('si la base ya no deja (la atendieron justo antes), avisa y no finge que se guardó', async () => {
    svc.getChangeRequests.mockResolvedValue([mine]);
    svc.updateChangeRequest.mockResolvedValue(false);
    render(<ClientPortalPage />);
    fireEvent.click(await screen.findByText('Editar'));
    fireEvent.click(await screen.findByText('Guardar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('ya trabajó en esta petición')));
  });

});
