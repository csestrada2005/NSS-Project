import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientWarehouse, cellText, columnsFor, rowsOf } from './ClientWarehouse';

// BX1: la tabla del almacén se arma con lo que mande BiuBox sin romperse si trae campos que no conocemos.
describe('ClientWarehouse', () => {
  it('toma la lista de la respuesta, sea cual sea su nombre', () => {
    expect(rowsOf({ orders: [{ number: 'PED-1' }], has_more: false, next_cursor: null })).toEqual([{ number: 'PED-1' }]);
    expect(rowsOf({ products: [{ sku: 'A' }, null, 3] })).toEqual([{ sku: 'A' }]);
    expect(rowsOf(null)).toEqual([]);
    expect(rowsOf({ has_more: false })).toEqual([]);
  });

  it('columnas conocidas primero; si no viene ninguna, los datos simples de la primera fila', () => {
    expect(columnsFor('orders', [{ number: 'P', status: 'shipped', extra: 1 }])).toEqual(['number', 'status']);
    expect(columnsFor('activity', [{ occurred_at: 'x', channel: 'api', description: 'd', object_type: 'order', number: 'P', partial: false }]))
      .toEqual(['occurred_at', 'description', 'object_type', 'number', 'channel']);   // forma real (check BX1); «partial» no se enseña
    expect(columnsFor('invoices', [{ action: 'canceled', at: 'x', meta: { a: 1 }, who: 'k7' }])).toEqual(['action', 'at', 'who']);
    expect(columnsFor('activity', [])).toEqual([]);
  });

  it('textos: dinero, fechas, estados en español y vacíos', () => {
    expect(cellText('total', { amount: 1299.5, currency: 'MXN' }, 'es')).toMatch(/1,299\.50/);
    expect(cellText('status', 'shipped', 'es')).toBe('Enviado');
    expect(cellText('status', 'algo_nuevo', 'es')).toBe('algo_nuevo');
    expect(cellText('status', 'shipped', 'en')).toBe('shipped');
    expect(cellText('ordered_at', '2026-12-09T02:18:56+00:00', 'es')).toMatch(/2026/);
    expect(cellText('carrier', null, 'es')).toBe('—');
    expect(cellText('object_type', 'inbound_shipment', 'es')).toBe('Envío al almacén');
    expect(cellText('items', [{ a: 1 }], 'es')).toBe('…');
  });
});

// BX2: la tarjeta pregunta cada 30 s si llegó un aviso; si cambió, vuelve a pedir la lista abierta (y si no, no).
vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer x' }) }) } }));

describe('ClientWarehouse refresco por avisos', () => {
  let lastEventAt: string | null = null;
  const urls: string[] = [];
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    urls.length = 0; lastEventAt = null;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      const body = url.endsWith('/biubox') ? { linked: true, connected: true, lastEventAt } : { orders: [{ number: 'PED-1', status: 'shipped' }], next_cursor: null };
      return { ok: true, json: async () => body } as Response;
    }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const orderCalls = () => urls.filter((u) => u.endsWith('/biubox/orders')).length;
  const flush = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

  it('sin aviso nuevo no recarga; con aviso nuevo sí', async () => {
    render(<ClientWarehouse groupId="g1" lang="es" />);
    await flush();
    expect(screen.getByText('Enviado')).toBeTruthy();
    expect(orderCalls()).toBe(1);
    await act(async () => { vi.advanceTimersByTime(30_000); });
    await flush();
    expect(orderCalls()).toBe(1);
    lastEventAt = '2026-12-23T18:00:00Z';
    await act(async () => { vi.advanceTimersByTime(30_000); });
    await flush();
    expect(orderCalls()).toBe(2);
  });

  it('sin almacén conectado la tarjeta no aparece y no pide listas', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { urls.push(url); return { ok: true, json: async () => ({ linked: true, connected: false, lastEventAt: null }) } as Response; }));
    const { container } = render(<ClientWarehouse groupId="g1" lang="es" />);
    await flush();
    expect(container.innerHTML).toBe('');
    expect(orderCalls()).toBe(0);
  });
});
