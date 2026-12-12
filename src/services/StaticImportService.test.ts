import { describe, it, expect, vi, beforeEach } from 'vitest';

const step = vi.hoisted(() => vi.fn());
vi.mock('./PlatformService', () => ({ platformService: { staticImportStep: step } }));

import { uploadStaticSite, UPLOAD_PARALLEL, type StaticZipPlan } from './StaticImportService';

const plan = (n: number): StaticZipPlan => ({
  zip: { file: (name: string) => ({ async: async () => btoa(name) }) } as unknown as StaticZipPlan['zip'],
  files: Array.from({ length: n }, (_, i) => ({ path: i === 0 ? 'index.html' : `f${i}.css`, zipName: `z${i}`, size: 1 })),
  discarded: [], totalBytes: n,
});
const err = (status?: number, code?: string) => Object.assign(new Error(code ?? 'Failed to fetch'), { status, code });
const NO_WAIT = [0, 0, 0, 0, 0];

beforeEach(() => { step.mockReset(); });

describe('uploadStaticSite', () => {
  it('un corte de red se reintenta y la subida sigue; un reintento que contesta DUPLICATE ya quedó', async () => {
    let cut = 2;
    step.mockImplementation(async (_p: string, s: string, body?: { path: string }) => {
      if (s === 'files' && body?.path === 'f3.css' && cut-- > 0) throw cut === 0 ? err(409, 'DUPLICATE') : err();
      if (s === 'files' && body?.path === 'f5.css' && cut === -1) { cut = -2; throw err(502, 'UPLOAD_FAILED'); }
    });
    const progress: number[] = [];
    await uploadStaticSite('p', plan(8), (d) => progress.push(d), NO_WAIT);
    expect(progress.at(-1)).toBe(8);
    expect(step.mock.calls.at(-1)?.[1]).toBe('finish');
  });

  it('un 4xx (tope, archivo no permitido) no se reintenta; tampoco un DUPLICATE en el primer intento', async () => {
    step.mockRejectedValueOnce(err(413, 'TOO_MANY'));
    await expect(uploadStaticSite('p', plan(3), undefined, NO_WAIT)).rejects.toMatchObject({ code: 'TOO_MANY' });
    expect(step).toHaveBeenCalledTimes(1);
    step.mockReset();
    step.mockRejectedValueOnce(err(409, 'DUPLICATE'));
    await expect(uploadStaticSite('p', plan(3), undefined, NO_WAIT)).rejects.toMatchObject({ code: 'DUPLICATE' });
  });

  it('el primero va solo; luego nunca más de 4 a la vez; si uno se rinde, espera a los que iban en camino, no empieza más y no termina', async () => {
    let live = 0, peak = 0, liveAtFirst = -1;
    const order: string[] = [];
    step.mockImplementation(async (_p: string, s: string, body?: { path: string }) => {
      if (s !== 'files') return;
      if (body!.path === 'index.html') liveAtFirst = live;
      live++; peak = Math.max(peak, live); order.push(body!.path);
      await new Promise((ok) => setTimeout(ok, 5));
      live--;
      if (body!.path === 'f6.css') throw err();                     // red caída que no vuelve
    });
    await expect(uploadStaticSite('p', plan(40), undefined, [0, 0])).rejects.toThrow();
    expect(liveAtFirst).toBe(0);
    expect(peak).toBeLessThanOrEqual(UPLOAD_PARALLEL);
    expect(live).toBe(0);                                             // nada en camino al lanzar: la limpieza no choca con una subida
    expect(new Set(order).size).toBeLessThan(40);                     // no se subió todo: tras rendirse ya no empezó más
    expect(step.mock.calls.some((c) => c[1] === 'finish')).toBe(false);
  });
});
