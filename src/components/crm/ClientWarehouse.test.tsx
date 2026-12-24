import { describe, expect, it } from 'vitest';
import { cellText, columnsFor, rowsOf } from './ClientWarehouse';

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
