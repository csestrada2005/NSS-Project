import { describe, it, expect } from 'vitest';
import { groupFindings, runsLeftClient, type AnalystFinding } from './analyst';

const f = (key: string, section: AnalystFinding['section'], severity: 1 | 2 | 3 = 2): AnalystFinding => ({ key, section, severity, title: key, detail: '' });

describe('analyst utils', () => {
  it('agrupa en el orden del reporte, sin secciones vacías, lo más grave primero', () => {
    const g = groupFindings([f('a', 'escapando'), f('b', 'urgente', 1), f('c', 'urgente', 3), f('d', 'costos')], new Set());
    expect(g.sections.map((s) => s.section)).toEqual(['urgente', 'costos', 'escapando']);
    expect(g.sections[0].items.map((x) => x.key)).toEqual(['c', 'b']);
    expect(g.hidden).toEqual([]);
  });

  it('los atendidos salen de las secciones y se apartan; una sección que se queda vacía desaparece', () => {
    const g = groupFindings([f('a', 'urgente'), f('b', 'costos')], new Set(['a']));
    expect(g.sections.map((s) => s.section)).toEqual(['costos']);
    expect(g.hidden.map((x) => x.key)).toEqual(['a']);
  });

  it('sin hallazgos todo queda vacío', () => {
    expect(groupFindings([], new Set())).toEqual({ sections: [], hidden: [] });
  });

  it('corridas: 5 en 24 h; cuando se acaban dice a qué hora se libera la más vieja', () => {
    const now = new Date('2026-11-20T12:00:00Z');
    const h = (n: number) => new Date(now.getTime() - n * 3_600_000).toISOString();
    expect(runsLeftClient([], now)).toEqual({ left: 5, nextAt: null });
    expect(runsLeftClient([h(1), h(2)], now).left).toBe(3);
    const full = runsLeftClient([h(1), h(2), h(3), h(4), h(10)], now);
    expect(full.left).toBe(0);
    expect(full.nextAt?.toISOString()).toBe(new Date(now.getTime() - 10 * 3_600_000 + 86_400_000).toISOString());
    expect(runsLeftClient([h(25), h(30), h(1)], now).left).toBe(4);
  });
});
