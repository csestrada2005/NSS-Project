import { describe, it, expect } from 'vitest';
import { buildTeamRows, ago, type TeamBusiness } from './teamStats';

const NOW = new Date(2026, 10, 10, 15, 0, 0);
const p = (id: string, role: string | null, name: string | null = null) => ({ id, full_name: name, email: `${id}@nebustudio.com`, role, last_seen: null });
const none: TeamBusiness = { leads: [], deals: [], targets: [] };

describe('buildTeamRows', () => {
  it('sin rol no es del equipo; vendedores primero y luego por nombre; sin nombre usa el correo', () => {
    const rows = buildTeamRows([p('z', 'marketing', 'Zoe'), p('x', null), p('v2', 'vendedor', 'Vera'), p('a', 'admin', 'Ana'), p('v1', 'vendedor')], none, NOW);
    expect(rows.map((r) => r.id)).toEqual(['v1', 'v2', 'a', 'z']);
    expect(rows[0].name).toBe('v1@nebustudio.com');
    expect(rows.find((r) => r.id === 'x')).toBeUndefined();
  });

  it('cuenta por persona: leads activos, deals abiertos (incluye etapas viejas), cerrado del mes y su meta', () => {
    const rows = buildTeamRows([p('v1', 'vendedor'), p('v2', 'vendedor')], {
      leads: [{ owner_id: 'v1', status: 'new' }, { owner_id: 'v1', status: 'not_interested' }, { owner_id: 'v2', status: 'contacted' }],
      deals: [
        { user_id: 'v1', stage: 'proposal', value: 100, closed_at: null },
        { user_id: 'v1', stage: 'prospecting', value: 100, closed_at: null },
        { user_id: 'v1', stage: 'closed_won', value: 5000, closed_at: new Date(2026, 10, 2).toISOString() },
        { user_id: 'v1', stage: 'closed_won', value: 9000, closed_at: new Date(2026, 9, 2).toISOString() },
        { user_id: 'v2', stage: 'closed_lost', value: 700, closed_at: new Date(2026, 10, 3).toISOString() },
      ],
      targets: [{ user_id: 'v1', target: 20000 }],
    }, NOW);
    const v1 = rows.find((r) => r.id === 'v1')!;
    const v2 = rows.find((r) => r.id === 'v2')!;
    expect([v1.leads, v1.openDeals, v1.closedThisMonth, v1.target]).toEqual([1, 2, 5000, 20000]);
    expect([v2.leads, v2.openDeals, v2.closedThisMonth, v2.target]).toEqual([1, 0, 0, null]);
  });
});

describe('ago', () => {
  it('nunca / ahora / minutos / horas / días, en los dos idiomas', () => {
    const t = (min: number) => new Date(NOW.getTime() - min * 60000).toISOString();
    expect(ago(null, NOW, 'es')).toBe('nunca');
    expect(ago(t(0), NOW, 'es')).toBe('ahora');
    expect(ago(t(5), NOW, 'es')).toBe('hace 5 min');
    expect(ago(t(180), NOW, 'es')).toBe('hace 3 h');
    expect(ago(t(60 * 24 * 2), NOW, 'en')).toBe('2 d ago');
  });
});
