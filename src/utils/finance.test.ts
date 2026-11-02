import { describe, it, expect } from 'vitest';
import { monthKey, addMonths, lastMonths, costAppliesTo, monthTotals, profit, coverage, projectFigures, type CostRow } from './finance';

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

describe('projectFigures', () => {
  const base = { group_id: 'g', name: 'Luna', seller: 'Vera', deal_value: 25000, monthly_amount: 2500, closed_at: null, forge_project_id: 'f', collected: 10000, credits_usd: 100, credits_units: 3000, extras: 500 };

  it('convierte los dólares de Forge a pesos, suma gastos extra y resta la comisión estimada (10% x 3 meses)', () => {
    const f = projectFigures(base, 18, 30);
    expect(f.creditsMxn).toBe(1800);
    expect(f.commission).toBe(750);
    expect(f.spent).toBe(2300);
    expect(f.margin).toBe(10000 - 2300 - 750);
    expect(f.spentPct).toBeCloseTo(23, 5);
    expect(f.alert).toBe(false);
  });

  it('avisa cuando el gasto pasa del % permitido de lo cobrado (justo en el límite no avisa)', () => {
    expect(projectFigures({ ...base, credits_usd: 150 }, 18, 30).alert).toBe(true);
    expect(projectFigures({ ...base, credits_usd: 0, extras: 3000 }, 18, 30).alert).toBe(false);
  });

  it('gastó pero no ha cobrado nada: avisa; sin gasto y sin cobro: no avisa y no divide entre cero', () => {
    const f = projectFigures({ ...base, collected: 0 }, 18, 30);
    expect(f.alert).toBe(true);
    expect(f.spentPct).toBeNull();
    expect(projectFigures({ ...base, collected: 0, credits_usd: 0, extras: 0 }, 18, 30).alert).toBe(false);
  });

  it('margen negativo cuando cuesta más de lo cobrado; sin mensualidad no hay comisión', () => {
    expect(projectFigures({ ...base, collected: 1000 }, 18, 30).margin).toBeLessThan(0);
    expect(projectFigures({ ...base, monthly_amount: 0 }, 18, 30).commission).toBe(0);
  });
});
