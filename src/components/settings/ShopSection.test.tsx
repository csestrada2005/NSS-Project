import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer t' }) }) } }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), lang: 'es' }) }));

import { ShopSection } from './ShopSection';

const SHOP = { connected: true, nickname: 'SPICY', userId: '1', provider: 'mercadopago', stripeConnected: false, stripeAccount: null, catalog: [], shippingFee: 150, maxQty: 500, rejected: [] };
afterEach(() => vi.unstubAllGlobals());

// TG1: Ajustes → Tienda → Cobro elige Mercado Pago o Stripe; la llave de Stripe va a su propia ruta.
describe('ShopSection: Mercado Pago o Stripe', () => {
  it('cobra con Mercado Pago; al elegir Stripe pide su llave y la manda a /stripe', async () => {
    const fetchMock = vi.fn(async (url: string, o?: RequestInit) => ({ ok: true, json: async () => (o?.method === 'PUT'
      ? { ...SHOP, provider: 'stripe', stripeConnected: true, stripeAccount: 'S-PI-C Spicy' } : SHOP), url }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ShopSection projectId="p1" />);
    expect(await screen.findByText('shop.on:{"name":"SPICY"}')).toBeTruthy();
    fireEvent.click(screen.getByTestId('shop-pick-stripe'));
    expect(screen.getByText('shop.stripe.label')).toBeTruthy();
    expect(screen.queryByTestId('shop-use')).toBeNull();   // sin llave de Stripe no se puede elegir
    fireEvent.change(screen.getByTestId('shop-token'), { target: { value: 'sk_test_123' } });
    fireEvent.click(screen.getByTestId('shop-token-save'));
    await waitFor(() => expect(screen.getByText('shop.stripe.on:{"name":"S-PI-C Spicy"}')).toBeTruthy());
    const put = fetchMock.mock.calls.find(([, o]) => o?.method === 'PUT')!;
    expect([put[0], JSON.parse(String(put[1]!.body))]).toEqual(['/api/projects/p1/shop/stripe', { key: 'sk_test_123' }]);
  });

  it('con las dos llaves: «Cobrar con Mercado Pago» cambia con qué cobra', async () => {
    const both = { ...SHOP, provider: 'stripe', stripeConnected: true, stripeAccount: 'S-PI-C' };
    const fetchMock = vi.fn(async (_u: string, o?: RequestInit) => ({ ok: true, json: async () => (o?.method === 'PUT' ? { ...both, provider: 'mercadopago' } : both) }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ShopSection projectId="p1" />);
    expect(await screen.findByText('shop.stripe.on:{"name":"S-PI-C"}')).toBeTruthy();
    fireEvent.click(screen.getByTestId('shop-pick-mercadopago'));
    fireEvent.click(screen.getByTestId('shop-use'));
    await waitFor(() => expect(screen.getByText('shop.on:{"name":"SPICY"}')).toBeTruthy());
    const put = fetchMock.mock.calls.find(([, o]) => o?.method === 'PUT')!;
    expect([put[0], JSON.parse(String(put[1]!.body))]).toEqual(['/api/projects/p1/shop/provider', { provider: 'mercadopago' }]);
  });
});

describe('ShopSection: entrega', () => {
  it('«Sin envío» se guarda junto con los productos', async () => {
    const fetchMock = vi.fn(async (_u: string, o?: RequestInit) => ({ ok: true, json: async () => (o?.method === 'PUT' ? { ...SHOP, delivery: 'ninguno' } : SHOP) }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ShopSection projectId="p1" />);
    await screen.findByText('shop.on:{"name":"SPICY"}');
    expect(screen.getByTestId('shop-delivery-biubox').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('shop-delivery-ninguno'));
    expect(screen.getByText('shop.delivery.ningunoHint')).toBeTruthy();
    fireEvent.click(screen.getByTestId('shop-save'));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, o]) => o?.method === 'PUT')).toBe(true));
    const put = fetchMock.mock.calls.find(([, o]) => o?.method === 'PUT')!;
    expect([put[0], JSON.parse(String(put[1]!.body)).delivery]).toEqual(['/api/projects/p1/shop', 'ninguno']);
  });
});
