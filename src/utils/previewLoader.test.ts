import { describe, it, expect } from 'vitest';
import { createPreviewLoader } from './previewLoader';

// N6 (2026-10-31): las vistas previas de /forge se piden bajo demanda, de tres en tres, y lo ya pedido no se vuelve a pedir.
const deferred = () => {
  let resolve!: (v: string | null) => void;
  const promise = new Promise<string | null>((r) => { resolve = r; });
  return { promise, resolve };
};

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createPreviewLoader', () => {
  it('nunca hay más de 3 peticiones a la vez; las demás esperan su turno', async () => {
    const pending: Array<{ id: string; resolve: (v: string | null) => void }> = [];
    let active = 0;
    let maxActive = 0;
    const loader = createPreviewLoader((id) => {
      active++;
      maxActive = Math.max(maxActive, active);
      const d = deferred();
      pending.push({ id, resolve: (v) => { active--; d.resolve(v); } });
      return d.promise;
    }, 3);
    const all = Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => loader.load(id, 'v1')));
    expect(pending.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    pending[0].resolve('<a/>');
    await tick();
    expect(pending.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    pending[1].resolve('<b/>');
    pending[2].resolve('<c/>');
    await tick();
    pending[3].resolve('<d/>');
    await tick();
    pending[4].resolve('<e/>');
    expect(await all).toEqual(['<a/>', '<b/>', '<c/>', '<d/>', '<e/>']);
    expect(maxActive).toBeLessThanOrEqual(3);
  });

  it('lo ya pedido (mismo proyecto y versión) no se vuelve a pedir; otra versión sí', async () => {
    let calls = 0;
    const loader = createPreviewLoader(async () => { calls++; return '<html/>'; });
    await Promise.all([loader.load('p1', 'v1'), loader.load('p1', 'v1')]);
    await loader.load('p1', 'v1');
    expect(calls).toBe(1);
    await loader.load('p1', 'v2');
    expect(calls).toBe(2);
  });

  it('un fallo no se guarda: el siguiente intento vuelve a pedir', async () => {
    let calls = 0;
    const loader = createPreviewLoader(async () => {
      calls++;
      if (calls === 1) throw new Error('red');
      return '<ok/>';
    });
    expect(await loader.load('p1', 'v1')).toBeNull();
    await tick();
    expect(await loader.load('p1', 'v1')).toBe('<ok/>');
    expect(calls).toBe(2);
  });
});
