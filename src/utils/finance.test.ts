import { describe, it, expect } from 'vitest';
import { monthKey, addMonths, lastMonths, costAppliesTo, monthTotals, profit, coverage, type CostRow } from './finance';

const cost = (o: Partial<CostRow>): CostRow => ({ id: 'c', kind: 'fijo', name: 'x', amount: 100, start_month: '2026-10-01', end_month: null, source: 'manual', ...o });

describe('finance', () => {
  it('monthKey y addMonths cruzan el año hacia los dos lados', () => {
    expect(monthKey(new Date(2026, 10, 30))).toBe('2026-11-01');
    expect(addMonths('2026-11-01', 2)).toBe('2027-01-01');
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01');
  });

  it('lastMonths devuelve n meses terminando en el pedido, del más viejo al más nuevo', () => {
    expect(lastMonths('2026-11-01', 3)).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
    expect(lastMonths('2026-02-01', 3)).toEqual(['2025-12-01', '2026-01-01', '2026-02-01']);
  });

  it('un fijo sin fin cuenta desde su inicio y no antes; con fin deja de contar después', () => {
    const open = cost({});
    expect(costAppliesTo(open, '2026-09-01')).toBe(false);
    expect(costAppliesTo(open, '2026-10-01')).toBe(true);
    expect(costAppliesTo(open, '2027-05-01')).toBe(true);
    const ended = cost({ end_month: '2026-12-01' });
    expect(costAppliesTo(ended, '2026-12-01')).toBe(true);
    expect(costAppliesTo(ended, '2027-01-01')).toBe(false);
  });

  it('un variable cuenta sólo en su mes', () => {
    const v = cost({ kind: 'variable' });
    expect(costAppliesTo(v, '2026-10-01')).toBe(true);
    expect(costAppliesTo(v, '2026-11-01')).toBe(false);
  });

  it('monthTotals separa fijos y variables; sin costos son ceros', () => {
    const list = [cost({ amount: 500 }), cost({ id: 'b', amount: 200, end_month: '2026-10-01' }), cost({ id: 'c', kind: 'variable', amount: 50 }), cost({ id: 'd', kind: 'variable', amount: 70, start_month: '2026-09-01' })];
    expect(monthTotals(list, '2026-10-01')).toEqual({ fijos: 700, variables: 50 });
    expect(monthTotals(list, '2026-11-01')).toEqual({ fijos: 500, variables: 0 });
    expect(monthTotals([], '2026-11-01')).toEqual({ fijos: 0, variables: 0 });
  });

  it('profit resta fijos y variables (puede ser negativa) y coverage no divide entre cero', () => {
    expect(profit(1000, { fijos: 300, variables: 200 })).toBe(500);
    expect(profit(100, { fijos: 300, variables: 200 })).toBe(-400);
    expect(coverage(500, 1000)).toBe(0.5);
    expect(coverage(500, 0)).toBeNull();
  });
});
