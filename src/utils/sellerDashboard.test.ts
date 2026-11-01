import { describe, it, expect } from 'vitest';
import { buildSellerView, type SellerRaw } from './sellerDashboard';

const NOW = new Date(2026, 10, 10, 15, 0, 0);   // 10 nov 2026
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const empty: SellerRaw = { leads: [], deals: [], paidThisMonth: 0, tasks: [], target: null };
const deal = (o: object) => ({ id: 'd', title: 'Deal', value: 0, stage: 'proposal', monthly_amount: null, deadline: null, closed_at: null, ...o });

describe('buildSellerView', () => {
  it('vendedor sin datos: todo en cero, sin meta y sin errores', () => {
    const v = buildSellerView(empty, NOW, MONTHS);
    expect(v).toMatchObject({ activeLeads: 0, openDeals: 0, openValue: 0, closedThisMonth: 0, target: null, progress: null, today: [], monthlyToCollect: [] });
    expect(v.months).toHaveLength(6);
    expect(v.months.at(-1)).toMatchObject({ key: '2026-11', label: 'Nov', total: 0 });
    expect(v.months[0].key).toBe('2026-06');
  });

  it('cuenta abiertos (incluye etapas viejas), cerrado del mes y avance de la meta con tope en 100%', () => {
    const v = buildSellerView({
      ...empty,
      target: 25000,
      deals: [
        deal({ id: 'a', stage: 'proposal', value: 1000 }),
        deal({ id: 'b', stage: 'prospecting', value: 500 }),
        deal({ id: 'c', stage: 'closed_won', value: 10000, closed_at: '2026-11-03T12:00:00Z', monthly_amount: 800 }),
        deal({ id: 'd', stage: 'closed_won', value: 7000, closed_at: '2026-10-20T12:00:00Z' }),
        deal({ id: 'e', stage: 'closed_lost', value: 9999, closed_at: '2026-11-04T12:00:00Z' }),
      ],
    }, NOW, MONTHS);
    expect(v.openDeals).toBe(2);
    expect(v.openValue).toBe(1500);
    expect(v.closedThisMonth).toBe(10000);
    expect(v.progress).toBeCloseTo(0.4);
    expect(v.months.find((m) => m.key === '2026-10')!.total).toBe(7000);
    expect(v.monthlyToCollect).toEqual([{ id: 'c', title: 'Deal', monthly: 800 }]);
    expect(buildSellerView({ ...empty, target: 100, deals: [deal({ stage: 'closed_won', value: 500, closed_at: '2026-11-02T12:00:00Z' })] }, NOW, MONTHS).progress).toBe(1);
  });

  it('«Para hoy»: deadline mañana y vencido entran; en 20 días y deals cerrados no; vencido va antes', () => {
    const v = buildSellerView({
      ...empty,
      deals: [
        deal({ id: 'mañana', deadline: '2026-11-11' }),
        deal({ id: 'vencido', deadline: '2026-11-08' }),
        deal({ id: 'lejos', deadline: '2026-11-30' }),
        deal({ id: 'cerrado', stage: 'closed_won', deadline: '2026-11-09', closed_at: '2026-11-01T00:00:00Z' }),
      ],
    }, NOW, MONTHS);
    expect(v.today.map((t) => t.id)).toEqual(['vencido', 'mañana']);
    expect(v.today[0]).toMatchObject({ kind: 'deal_deadline', days: -2 });
    expect(v.today[1]).toMatchObject({ days: 1 });
  });

  it('«Para hoy»: lead Nuevo de hace 5 días entra; de hace 2, o ya contactado, no; no interesados no cuentan como activos', () => {
    const v = buildSellerView({
      ...empty,
      leads: [
        { id: 'frio', name: 'Frío', status: 'new', created_at: '2026-11-05T10:00:00' },
        { id: 'reciente', name: 'Reciente', status: 'new', created_at: '2026-11-08T10:00:00' },
        { id: 'tocado', name: 'Tocado', status: 'contacted', created_at: '2026-10-01T10:00:00' },
        { id: 'no', name: 'No', status: 'not_interested', created_at: '2026-10-01T10:00:00' },
      ],
    }, NOW, MONTHS);
    expect(v.today).toEqual([{ kind: 'lead_stale', id: 'frio', title: 'Frío', days: 5 }]);
    expect(v.activeLeads).toBe(3);
  });

  it('tareas: con fecha vencida van antes que las sin fecha; los leads fríos van al final', () => {
    const v = buildSellerView({
      ...empty,
      leads: [{ id: 'frio', name: 'Frío', status: null, created_at: '2026-11-01T10:00:00' }],
      tasks: [{ id: 'sin', title: 'Sin fecha', due_date: null }, { id: 'ayer', title: 'Ayer', due_date: '2026-11-09' }],
    }, NOW, MONTHS);
    expect(v.today.map((t) => t.id)).toEqual(['ayer', 'sin', 'frio']);
  });
});
