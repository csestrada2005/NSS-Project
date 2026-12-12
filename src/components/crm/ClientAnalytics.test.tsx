import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer x' }) }) } }));
vi.mock('recharts', () => ({ ResponsiveContainer: () => null, LineChart: () => null, Line: () => null, XAxis: () => null, YAxis: () => null, Tooltip: () => null }));

import { ClientAnalytics } from './ClientAnalytics';

const empty = { since: null, countOn: true, published: false, linked: false, totals: { visits: 0, views: 0 }, days: [], pages: [], sources: { direct: 0, search: 0, social: 0, other: 0 }, devices: { mobile: 0, desktop: 0 } };
let scores: object;
const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  scores = { linked: true, mobile: { perf: 81, a11y: 95, best: 100, seo: 92, measuredAt: '2026-12-01T00:00:00Z' }, desktop: null };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    return { ok: true, json: async () => (url.includes('/scores') ? scores : empty) };
  }));
});

describe('ClientAnalytics', () => {
  it('siempre aparece: sin visitas da el aviso para el cliente (no «publica de nuevo») y enseña las calificaciones; no hay botón de medir', async () => {
    render(<ClientAnalytics groupId="g1" lang="es" />);
    expect(screen.getByText('Analíticas')).toBeTruthy();
    expect(await screen.findByText(/Aún no hay visitas que mostrar/)).toBeTruthy();
    expect(await screen.findByText('81')).toBeTruthy();
    expect(screen.queryByText('Computadora')).toBeNull();                  // sin medir = no se enseña
    expect(screen.queryByText(/medir/i)).toBeNull();
    expect(calls.every((u) => u.startsWith('/api/client/groups/g1/'))).toBe(true);
  });

  it('sin calificaciones lo dice; cambiar el rango vuelve a pedir las visitas', async () => {
    scores = { linked: false, mobile: null, desktop: null };
    render(<ClientAnalytics groupId="g1" lang="es" />);
    expect(await screen.findByText(/aún no se ha medido/)).toBeTruthy();
    const before = calls.filter((u) => u.includes('/visits')).length;
    fireEvent.click(screen.getByText('7 días'));
    await waitFor(() => expect(calls.filter((u) => u.includes('/visits')).length).toBe(before + 1));
  });
});
