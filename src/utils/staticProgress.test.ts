import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRunId, withProgress } from './staticProgress';

describe('staticProgress', () => {
  afterEach(() => vi.useRealTimers());

  it('el runId es corto y seguro para el servidor', () => {
    for (let i = 0; i < 5; i++) expect(newRunId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(newRunId()).not.toBe(newRunId());
  });

  it('avisa cada paso nuevo una vez y en orden, cada segundo, y al terminar lee los últimos', async () => {
    vi.useFakeTimers();
    const reports = [{ steps: ['Revisando'], done: false }, { steps: ['Revisando', 'Cambiando el precio'], done: false }, { steps: ['Revisando', 'Cambiando el precio', 'Listo'], done: true }];
    const poll = vi.fn(async () => reports[Math.min(poll.mock.calls.length - 1, reports.length - 1)]);
    const got: [string, number][] = [];
    let finish!: (v: string) => void;
    const run = vi.fn((id: string) => new Promise<string>((r) => { expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/); finish = r; }));
    const p = withProgress(run, poll, (t, n) => got.push([t, n]));
    await vi.advanceTimersByTimeAsync(1000);
    expect(got).toEqual([['Revisando', 1]]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(got.map((g) => g[0])).toEqual(['Revisando', 'Cambiando el precio']);
    finish('ok');
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toBe('ok');
    expect(got.map((g) => g[0])).toEqual(['Revisando', 'Cambiando el precio', 'Listo']);   // la lectura final
  });

  it('si la consulta falla no pasa nada: el resultado llega igual', async () => {
    vi.useFakeTimers();
    const got: string[] = [];
    const p = withProgress(async () => 'ok', async () => { throw new Error('red'); }, (t) => got.push(t));
    await vi.advanceTimersByTimeAsync(50);
    expect(await p).toBe('ok');
    expect(got).toEqual([]);
  });

  it('si la llamada falla, el error sale y el sondeo se detiene', async () => {
    vi.useFakeTimers();
    const poll = vi.fn(async () => null);
    const p = withProgress(async () => { throw new Error('HTTP 502'); }, poll, () => {});
    await expect(p).rejects.toThrow('HTTP 502');
    const n = poll.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(poll.mock.calls.length).toBe(n);
  });
});
