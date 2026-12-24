import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClientSales } from './ClientSales';

vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer x' }) }) } }));

const order = (number: string, warehouse: unknown) => ({ number, createdAt: '2026-12-24T18:00:00Z', status: 'pagado', total: 870, shipping: 150,
  items: [{ name: 'Gummy Pack', qty: 1 }], buyer: { name: 'Ana', city: 'CDMX', state: 'CDMX' }, warehouse });

// BX3a/BX3b: ventas del sitio y en qué va cada una con el almacén; sin tienda, la tarjeta no aparece.
describe('ClientSales', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('muestra el estado del almacén de cada venta (o — si no va al almacén)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: true, orders: [
      order('W-1', { status: 'enviado', error: null }), order('W-2', { status: 'pendiente', error: null }),
      order('W-3', { status: 'rechazado', error: 'El SKU no existe' }), order('W-4', null), order('W-5', { status: 'cancelado', error: null }), { ...order('W-6', null), delivery: 'ninguno' },
    ] }))));
    render(<ClientSales groupId="g1" lang="es" />);
    expect(await screen.findByText('En almacén')).toBeTruthy();
    expect(screen.getByText('Enviando al almacén')).toBeTruthy();
    expect(screen.getByText('No lo aceptó: El SKU no existe')).toBeTruthy();
    expect(screen.getByText('Cancelado en el almacén')).toBeTruthy();
    expect(screen.getByText('Sin envío')).toBeTruthy();
    expect(screen.getAllByText('Pagado')).toHaveLength(6);
    expect(screen.getAllByText('1 × Gummy Pack')).toHaveLength(6);   // CP2: renglón tipo tarjeta, sin tabla
    expect(document.querySelector('table')).toBeNull();
  });

  it('sitio sin tienda → no se muestra', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ enabled: false, orders: [] })));
    vi.stubGlobal('fetch', f);
    const { container } = render(<ClientSales groupId="g1" lang="es" />);
    await vi.waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.innerHTML).toBe('');
  });
});
