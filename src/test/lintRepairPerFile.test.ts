import { describe, it, expect, vi, afterEach } from 'vitest';
import { platformService } from '../services/PlatformService';
import { Verifier } from '../services/Verifier';

// Check K4 (2026-10-18, pan-de-casa): una reparación del lint que no compiló tiró
// las 7 reparaciones pagadas. Ahora se juzga por archivo.
type Judge = { keepCompilingRepairs: (c: Map<string, string>, r: Map<string, string>) => Promise<Map<string, string>> };
const judge = Verifier as unknown as Judge;

afterEach(() => vi.restoreAllMocks());

describe('lint: juicio por archivo', () => {
  const current = new Map([['src/A.tsx', 'a0'], ['src/B.tsx', 'b0'], ['src/C.tsx', 'c0']]);

  it('todo compila → se quedan todas, con una sola compilación', async () => {
    const compile = vi.spyOn(platformService, 'compileSrc').mockResolvedValue({ html: '<html></html>' });
    const repaired = new Map([['src/A.tsx', 'a1'], ['src/B.tsx', 'b1'], ['src/C.tsx', 'c0']]);
    expect(await judge.keepCompilingRepairs(current, repaired)).toBe(repaired);
    expect(compile).toHaveBeenCalledTimes(1);
  });

  it('un archivo roto → sólo ese vuelve a lo anterior; los demás se quedan', async () => {
    vi.spyOn(platformService, 'compileSrc').mockImplementation(async (files) =>
      files['src/B.tsx'] === 'b1-roto' ? { error: 'Unexpected "}"' } : { html: '<html></html>' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const repaired = new Map([['src/A.tsx', 'a1'], ['src/B.tsx', 'b1-roto'], ['src/C.tsx', 'c1']]);
    const kept = await judge.keepCompilingRepairs(current, repaired);
    expect([...kept]).toEqual([['src/A.tsx', 'a1'], ['src/B.tsx', 'b0'], ['src/C.tsx', 'c1']]);
    expect(warn.mock.calls.map((c) => String(c[0])).some((m) => m.includes('src/B.tsx') && m.includes('Unexpected'))).toBe(true);
  });

  it('nada cambió → no compila nada', async () => {
    const compile = vi.spyOn(platformService, 'compileSrc');
    expect(await judge.keepCompilingRepairs(current, current)).toBe(current);
    expect(compile).not.toHaveBeenCalled();
  });
});
