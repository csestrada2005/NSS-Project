import { describe, it, expect, vi, afterEach } from 'vitest';
import { Verifier } from './Verifier';

// Ciclo de autocorrección de la revisión automática: máx. 2 vueltas, una vuelta que mete errores nuevos se descarta.
const BAD = "export const A = () => <div className=\"bg-[hsl(var(--x)/5)]\">hola</div>;\n";
const FIXED = "export const A = () => <div className=\"bg-[hsl(var(--x)/0.05)]\">hola</div>;\n";
const WORSE = FIXED + 'export const B = () => <p>Próximamente</p>;\n';
const PATH = 'src/components/sections/A.tsx';
const files = () => new Map([[PATH, BAD], ['src/pages/Index.tsx', "import { A } from '@/components/sections/A';\nexport default () => <A />;\n"]]);

const spyFix = (outputs: (string | null)[]) => {
  const fix = vi.spyOn(Verifier as any, 'fixBatch');
  outputs.forEach((o) => fix.mockImplementationOnce(async (_b: unknown, current: Map<string, string>) => (o === null ? null : new Map(current).set(PATH, o))));
  vi.spyOn(Verifier as any, 'keepCompilingRepairs').mockImplementation(async (_c: unknown, repaired: Map<string, string>) => repaired);
  return fix;
};

describe('Verifier.repairSiteChecks', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sin errores no llama al generador', async () => {
    const fix = spyFix([]);
    const ok = new Map([[PATH, FIXED]]);
    const r = await Verifier.repairSiteChecks(ok, ok);
    expect(fix).not.toHaveBeenCalled();
    expect(r).toMatchObject({ rounds: 0, remaining: [] });
  });

  it('una vuelta lo corrige y el archivo queda corregido', async () => {
    const fix = spyFix([FIXED]);
    const r = await Verifier.repairSiteChecks(files(), files());
    expect(fix).toHaveBeenCalledTimes(1);
    expect(r.remaining).toEqual([]);
    expect(r.files.get(PATH)).toBe(FIXED);
    // al generador solo le llegan los archivos con error
    expect((fix.mock.calls[0][0] as any).files.map((f: any) => f.path)).toEqual([PATH]);
  });

  it('una vuelta que mete errores nuevos se descarta y se para', async () => {
    const fix = spyFix([WORSE, FIXED]);
    const r = await Verifier.repairSiteChecks(files(), files());
    expect(fix).toHaveBeenCalledTimes(1);
    expect(r.files.get(PATH)).toBe(BAD);
    expect(r.remaining.map((x) => x.rule)).toEqual(['alpha-entero']);
  });

  it('máximo 2 vueltas: si el generador no corrige, quedan los errores', async () => {
    const fix = spyFix([null, null, FIXED]);
    const r = await Verifier.repairSiteChecks(files(), files());
    expect(fix).toHaveBeenCalledTimes(2);
    expect(r.rounds).toBe(2);
    expect(r.remaining).toHaveLength(1);
  });
});

describe('Verifier.repairSiteChecks · fail-open', () => {
  afterEach(() => vi.restoreAllMocks());

  it('si el revisor mismo falla, la generación sigue: devuelve los archivos tal cual y no llama al generador', async () => {
    const fix = vi.spyOn(Verifier as any, 'fixBatch');
    class Boom extends Map<string, string> { [Symbol.iterator](): any { throw new Error('boom'); } }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const input = new Boom([[PATH, BAD]]);
    const r = await Verifier.repairSiteChecks(input, input);
    expect(r.files).toBe(input);
    expect(r).toMatchObject({ found: [], remaining: [], rounds: 0, unused: [] });
    expect(fix).not.toHaveBeenCalled();
  });
});
