import { describe, it, expect } from 'vitest';
import { contextFromPath, shouldPing, formatDuration, whereLabel, groupHours, localDay, IDLE_MS, type HourRow } from './office';

const PID = '3f2b8c1e-9a4d-4e6f-8b1c-2d3e4f5a6b7c';

describe('office', () => {
  it('la ruta del studio y del hub dicen en qué proyecto de Wyrd está; lo demás es una sección del CRM', () => {
    expect(contextFromPath(`/studio/${PID}`)).toEqual({ kind: 'studio', projectId: PID });
    expect(contextFromPath(`/projects/${PID.toUpperCase()}/hub`)).toEqual({ kind: 'studio', projectId: PID });
    expect(contextFromPath('/leads')).toEqual({ kind: 'crm', section: 'leads' });
    expect(contextFromPath('/')).toEqual({ kind: 'crm', section: 'inicio' });
    expect(contextFromPath('/deals/legacy')).toEqual({ kind: 'crm', section: 'deals' });
  });

  it('un id que no es uuid no se manda como proyecto (cae a sección del CRM)', () => {
    expect(contextFromPath('/studio/abc')).toEqual({ kind: 'crm', section: 'studio' });
    expect(contextFromPath(`/projects/${PID}`)).toEqual({ kind: 'crm', section: 'projects' });
  });

  it('se avisa sólo con la pestaña visible y movimiento en los últimos 5 minutos', () => {
    const now = 1_000_000;
    expect(shouldPing({ visible: true, lastActivity: now - 1000, now })).toBe(true);
    expect(shouldPing({ visible: true, lastActivity: now - IDLE_MS + 1, now })).toBe(true);
    expect(shouldPing({ visible: true, lastActivity: now - IDLE_MS, now })).toBe(false);
    expect(shouldPing({ visible: false, lastActivity: now, now })).toBe(false);
  });

  it('formatDuration', () => {
    expect(formatDuration(0)).toBe('< 1 min');
    expect(formatDuration(59)).toBe('< 1 min');
    expect(formatDuration(60)).toBe('1 min');
    expect(formatDuration(2700)).toBe('45 min');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(5400)).toBe('1 h 30 min');
  });

  it('whereLabel usa el nombre del proyecto en Wyrd y el nombre de la sección en el CRM', () => {
    expect(whereLabel({ kind: 'studio', project_name: 'luna-web', section: null }, 'es')).toBe('luna-web (Wyrd)');
    expect(whereLabel({ kind: 'studio', project_name: null, section: null }, 'es')).toBe('Proyecto de Wyrd (Wyrd)');
    expect(whereLabel({ kind: 'crm', project_name: null, section: 'groups' }, 'es')).toBe('Grupos');
    expect(whereLabel({ kind: 'crm', project_name: null, section: 'raro' }, 'es')).toBe('raro');
    expect(whereLabel({ kind: 'crm', project_name: null, section: 'tasks' }, 'en')).toBe('Tasks');
  });

  it('groupHours suma por persona, ordena por más horas y ordena el desglose', () => {
    const r = (user_id: string, seconds: number, section: string): HourRow => ({ user_id, name: user_id, role: 'dev', kind: 'crm', project_id: null, project_name: null, section, seconds });
    const g = groupHours([r('a', 600, 'leads'), r('b', 5000, 'tasks'), r('a', 1800, 'groups')]);
    expect(g.map((x) => [x.user_id, x.total])).toEqual([['b', 5000], ['a', 2400]]);
    expect(g[1].rows.map((x) => x.section)).toEqual(['groups', 'leads']);
    expect(groupHours([])).toEqual([]);
  });

  it('localDay cruza meses y años', () => {
    const now = new Date(2026, 0, 2);
    expect(localDay(now)).toBe('2026-01-02');
    expect(localDay(now, 6)).toBe('2025-12-27');
  });
});
