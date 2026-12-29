import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const nav = vi.fn();
const svc = vi.hoisted(() => ({
  getPlan: vi.fn(),
  getMyGroups: vi.fn(),
  getProjectUpdates: vi.fn(),
  getClientPreview: vi.fn(),
  getChangeRequests: vi.fn(),
  addChangeRequest: vi.fn(),
  updateChangeRequest: vi.fn(),
  deleteChangeRequest: vi.fn(),
  getCharges: vi.fn(),
  ensurePlanCharges: vi.fn(),
  CHANGE_STATUS: { recibido: { es: 'Recibido', en: 'Received' }, en_proceso: { es: 'En proceso', en: 'In progress' }, listo: { es: 'Listo', en: 'Done' } },
  getTranscripts: vi.fn(),
}));
const plat = vi.hoisted(() => ({ staticClientConfig: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());

vi.mock('react-router-dom', () => ({ useNavigate: () => nav }));
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AreaChart: () => <div data-testid="visits-area-chart" />,
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  CartesianGrid: () => null,
}));
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'cli' }, profile: { role: 'cliente' } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));
vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer t' }) }) } }));

import ClientPortalPage from './ClientPortalPage';

const emptyVisits = {
  since: null,
  countOn: true,
  published: false,
  totals: { visits: 0, views: 0 },
  days: [],
  pages: [],
  sources: { direct: 0, search: 0, social: 0, other: 0 },
  devices: { mobile: 0, desktop: 0 },
};

beforeEach(() => {
  vi.clearAllMocks();
  svc.getPlan.mockResolvedValue(null);
  svc.getMyGroups.mockResolvedValue([{ id: 'g1', name: 'Sitio Luna', kind: 'project', deal_id: 'd1', created_by: 'v1', created_at: '2026-11-02T09:00:00Z' }]);
  svc.getProjectUpdates.mockResolvedValue([{ id: 'u1', group_id: 'g1', author_id: 'dev', body: 'Portada lista', created_at: '2026-11-02T10:00:00Z' }]);
  svc.getClientPreview.mockResolvedValue({ html: '<html><body>hola</body></html>', published_at: '2026-11-02T10:30:00Z' });
  plat.staticClientConfig.mockResolvedValue({ enabled: true, previewHost: 'preview.test' });
  svc.getChangeRequests.mockResolvedValue([]);
  svc.addChangeRequest.mockResolvedValue(true);
  svc.getCharges.mockResolvedValue([]);
  svc.ensurePlanCharges.mockResolvedValue(0);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/visits')) return { ok: true, json: async () => emptyVisits };
    if (url.includes('/scores')) return { ok: true, json: async () => ({ linked: true, mobile: { perf: 94, a11y: 96, best: 100, seo: 100, measuredAt: '2026-12-01T00:00:00Z' }, desktop: null }) };
    return { ok: false, json: async () => ({}) };
  }));
});

afterEach(() => vi.unstubAllGlobals());

describe('ClientPortalPage (UI2 Bento)', () => {
  it('muestra la versión publicada en un iframe aislado (sin allow-same-origin) para proyectos antiguos sin token', async () => {
    render(<ClientPortalPage />);
    const frame = await screen.findByTitle('Sitio Luna');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-modals');
    expect(frame.getAttribute('srcdoc')).toContain('hola');
  });

  it('sitio importado publicado: muestra estado Publicado y botón «Abrir sitio» en pestaña nueva sin iframe', async () => {
    svc.getClientPreview.mockResolvedValue({ html: '', published_at: '2026-11-02T10:30:00Z', site_token: 'a'.repeat(26) });
    render(<ClientPortalPage />);
    const link = await screen.findByRole('link', { name: 'Abrir sitio' });
    expect(link.getAttribute('href')).toBe(`https://${'a'.repeat(26)}.preview.test/`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('Publicado')).toBeTruthy();
    expect(screen.queryByTitle('Sitio Luna')).toBeNull();
  });

  it('sitio importado pero el servidor no da el host: avisa y no inventa dirección', async () => {
    plat.staticClientConfig.mockResolvedValue({ enabled: false, previewHost: null });
    svc.getClientPreview.mockResolvedValue({ html: '', published_at: '2026-11-02T10:30:00Z', site_token: 'a'.repeat(26) });
    render(<ClientPortalPage />);
    expect(await screen.findByText(/no está disponible por ahora/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Abrir sitio' })).toBeNull();
  });

  it('sin versión publicada avisa que aún no hay nada que revisar y muestra En preparación', async () => {
    svc.getClientPreview.mockResolvedValue(null);
    render(<ClientPortalPage />);
    expect(await screen.findByText(/Aún no hay versión para revisar/)).toBeTruthy();
    expect(screen.getByText('En preparación')).toBeTruthy();
    expect(screen.queryByTitle('Sitio Luna')).toBeNull();
  });

  it('el panel del cliente ya no muestra los transcripts de llamadas', async () => {
    render(<ClientPortalPage />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(screen.queryByText(/Transcripts de llamadas/)).toBeNull();
    expect(svc.getTranscripts).not.toHaveBeenCalled();
  });

  it('mientras llegan los cambios pedidos NO dice «vacío»', async () => {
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

  it('muestra la franja discreta de pagos pendientes (2A) solo cuando el cliente debe algo y lleva a /finance', async () => {
    svc.getCharges.mockResolvedValue([
      { id: 'c1', payment_id: 'p1', group_id: 'g1', kind: 'unico', period: null, concept: 'Mensualidad enero', amount: 3000, status: 'pending', due_date: '2026-12-31', paid_at: null },
    ]);
    render(<ClientPortalPage />);
    const banner = await screen.findByTestId('pending-payments-banner');
    expect(banner.textContent).toContain('$3,000');
    expect(banner.textContent).toContain('Mensualidad enero');
    fireEvent.click(screen.getByText('Ver pagos / pagar'));
    expect(nav).toHaveBeenCalledWith('/finance');
  });

  it('cuando está al corriente NO muestra la franja de pagos pendientes', async () => {
    svc.getCharges.mockResolvedValue([
      { id: 'c1', payment_id: 'p1', group_id: 'g1', kind: 'unico', period: null, concept: 'Anticipo', amount: 3000, status: 'paid', due_date: null, paid_at: '2026-12-01' },
    ]);
    render(<ClientPortalPage />);
    await screen.findByText('Sitio Luna');
    expect(screen.queryByTestId('pending-payments-banner')).toBeNull();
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

describe('ClientPortalPage: Bento y pestañas de negocio', () => {
  const answer = (routes: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    return hit ? { ok: true, json: async () => hit[1] } : { ok: false, json: async () => ({}) };
  }));

  it('solo página: sin pestañas y sin Avances; enseña Visitas a ancho completo, De dónde llegan, Calificación del sitio y Pedir un cambio; 7/30/90 días recarga visitas', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('/visits')) {
        return {
          ok: true,
          json: async () => ({
            since: '2026-11-01',
            countOn: true,
            published: true,
            totals: { visits: 8964, views: 22410 },
            days: [{ day: '2026-12-28', visits: 120, views: 300 }],
            pages: [{ path: '/', visits: 500, views: 900 }],
            sources: { search: 4213, social: 2510, direct: 1614, other: 627 },
            devices: { mobile: 70, desktop: 30 },
          }),
        };
      }
      if (url.includes('/scores')) {
        return { ok: true, json: async () => ({ linked: true, mobile: { perf: 94, a11y: 96, best: 100, seo: 100, measuredAt: '2026-12-01T00:00:00Z' }, desktop: null }) };
      }
      return { ok: false, json: async () => ({}) };
    }));

    render(<ClientPortalPage />);
    expect(await screen.findByTestId('bento-visits')).toBeTruthy();
    expect(await screen.findByText('8,964')).toBeTruthy();
    expect(screen.getByText('22,410')).toBeTruthy();
    expect(screen.queryByTestId('bento-updates')).toBeNull();
    expect(screen.queryByText('Portada lista')).toBeNull();
    expect(screen.getByTestId('bento-sources').textContent).toContain('Buscadores');
    await waitFor(() => expect(screen.getByTestId('bento-scores').textContent).toContain('94'));
    expect(screen.getByTestId('bento-scores').textContent).toContain('Google (SEO)');
    expect(screen.getByTestId('bento-changes')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Secciones' })).toBeNull();
    expect(screen.queryByTestId('overview-shop')).toBeNull();
    expect(screen.queryByTestId('overview-box')).toBeNull();

    const before = calls.filter((u) => u.includes('/visits')).length;
    fireEvent.click(screen.getByText('7 días'));
    await waitFor(() => expect(calls.filter((u) => u.includes('/visits')).length).toBe(before + 1));
  });

  it('con tienda y almacén: 3 pestañas limpias (Mi sitio, Ventas, Almacén); ignora pendientes de más de 24 h y cada tarjeta abre su pestaña', async () => {
    const now = new Date().toISOString();
    const oldPending = new Date(Date.now() - 30 * 3_600_000).toISOString();
    answer({
      '/visits': emptyVisits,
      '/scores': { linked: false, mobile: null, desktop: null },
      '/shop/orders': {
        enabled: true,
        orders: [
          { number: 'W-2', createdAt: now, status: 'pagado', total: 720, items: [{ name: 'Gummy Pack', qty: 2 }], buyer: { name: 'Ana', city: null, state: null }, warehouse: { status: 'enviado' } },
          { number: 'W-1', createdAt: now, status: 'pendiente', total: 360, items: [{ name: 'Gummy Pack', qty: 1 }], buyer: { name: 'Beto', city: null, state: null }, warehouse: null },
          { number: 'W-OLD', createdAt: oldPending, status: 'pendiente', total: 999, items: [{ name: 'Abandonado', qty: 1 }], buyer: { name: 'Carlos', city: null, state: null }, warehouse: null },
        ],
      },
      '/biubox/inventory': { products: [{ sku: 'A', name: 'Gummy Pack', available_quantity: 8 }, { sku: 'B', name: 'Mix', available_quantity: 140 }] },
      '/biubox': { linked: true, connected: true },
    });
    render(<ClientPortalPage />);
    const shop = await screen.findByTestId('overview-shop');
    expect(shop.textContent).toMatch(/Esta semana vendiste \$720/);
    expect(shop.textContent).toMatch(/1 pedido pagado · 1 esperando pago/);
    const boxCard = await screen.findByTestId('overview-box');
    await waitFor(() => expect(boxCard.textContent).toMatch(/1 producto se está acabando.*Gummy Pack: quedan 8.*1 pedido enviado por el almacén/));
    expect(screen.getAllByRole('tab').map((b) => b.textContent)).toEqual(['Mi sitio', 'Ventas', 'Almacén']);
    fireEvent.click(screen.getByText('Ver mis ventas'));
    const sales = await screen.findByTestId('client-sales');
    expect(sales.textContent).toContain('W-2');
    expect(sales.textContent).toContain('W-1');
    expect(sales.textContent).not.toContain('W-OLD');
    expect(screen.queryByTestId('overview-shop')).toBeNull();
  });

  it('el almacén no responde: la tarjeta lo dice y el resto carga', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/biubox/inventory') ? { ok: false, json: async () => ({ error: 'busy' }) }
      : url.includes('/shop/orders') ? { ok: true, json: async () => ({ enabled: true, orders: [] }) }
      : url.includes('/biubox') ? { ok: true, json: async () => ({ linked: true, connected: true }) }
      : url.includes('/visits') ? { ok: true, json: async () => emptyVisits }
      : url.includes('/scores') ? { ok: true, json: async () => ({ linked: false, mobile: null, desktop: null }) }
      : { ok: false, json: async () => ({}) }));
    render(<ClientPortalPage />);
    expect((await screen.findByTestId('overview-shop')).textContent).toMatch(/vendiste \$0\.00/);
    await waitFor(() => expect(screen.getByTestId('overview-box').textContent).toMatch(/El almacén no respondió/));
  });
});

describe('ClientPortalPage: corregir lo que el cliente mandó', () => {
  const mine = { id: 'r1', group_id: 'g1', author_id: 'cli', body: 'Cambia el logo', created_at: '2026-11-03T09:00:00Z', edited_at: null };

  it('el cliente edita su petición mientras no haya un avance posterior', async () => {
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
    svc.getChangeRequests.mockResolvedValue([{ ...mine, created_at: '2026-11-01T09:00:00Z' }]);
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
