import { describe, it, expect } from 'vitest';
import { daysLeft, sortTasks, type CrmTask } from './tasks';

const NOW = new Date(2026, 10, 10, 15, 0, 0);
const task = (o: Partial<CrmTask>): CrmTask => ({ id: 'x', title: 't', detail: null, created_by: 'a', assigned_to: 'b', status: 'pendiente', due_date: null, created_at: '2026-11-01T00:00:00Z', done_at: null, ...o });

describe('daysLeft', () => {
  it('sin fecha = null; hoy 0; mañana 1; ayer -1', () => {
    expect(daysLeft(null, NOW)).toBeNull();
    expect(daysLeft('2026-11-10', NOW)).toBe(0);
    expect(daysLeft('2026-11-11', NOW)).toBe(1);
    expect(daysLeft('2026-11-09', NOW)).toBe(-1);
  });
});

describe('sortTasks', () => {
  it('abiertas por fecha más próxima (vencidas primero), las sin fecha después; hechas al final, la más reciente arriba; canceladas fuera', () => {
    const r = sortTasks([
      task({ id: 'sin' }),
      task({ id: 'lejos', due_date: '2026-12-01' }),
      task({ id: 'hecha-vieja', status: 'hecha', done_at: '2026-11-02T00:00:00Z' }),
      task({ id: 'vencida', due_date: '2026-11-05', status: 'en_curso' }),
      task({ id: 'hecha-nueva', status: 'hecha', done_at: '2026-11-09T00:00:00Z' }),
      task({ id: 'cancelada', status: 'cancelada' }),
    ]);
    expect(r.map((t) => t.id)).toEqual(['vencida', 'lejos', 'sin', 'hecha-nueva', 'hecha-vieja']);
  });
});
