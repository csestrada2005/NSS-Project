import { describe, it, expect, vi, afterEach } from 'vitest';
import { Implementer } from './Implementer';
import type { BuildStep } from './Architect';
import { mountOrphanSections } from '../utils/indexMount.js';

// 6E-F · Y1: el plan real de Priority tenía el paso 7 (AreasSection) con requires [1,7]. Ningún paso se queda sin ejecutar en silencio.
const step = (order: number, file_path: string, requires_steps: number[] = [], action: 'create' | 'modify' = 'create'): BuildStep =>
  ({ order, file_path, action, requires_steps, description: `paso ${order}` }) as BuildStep;

const PLAN: BuildStep[] = [
  step(1, 'src/components/layout/Header.tsx', [], 'modify'),
  step(2, 'src/components/HeroSection.tsx', [1]),
  step(3, 'src/components/AreasSection.tsx', [1, 3]),
  step(4, 'src/pages/Index.tsx', [3], 'modify'),
];

const section = (name: string) => `export default function ${name}() { return <section>${name}</section>; }\n`;

afterEach(() => vi.restoreAllMocks());

function stubSteps() {
  return vi.spyOn(Implementer as never, 'executeStep' as never).mockImplementation((async (s: BuildStep) => {
    if (s.file_path === 'src/pages/Index.tsx') return 'const Index = () => (<div>Welcome to Your New App</div>);\nexport default Index;\n';
    return section(s.file_path.split('/').pop()!.replace('.tsx', ''));
  }) as never);
}

const MEMORY = {} as never;

describe('Implementer · pasos que nunca se cumplen', () => {
  it('un paso que depende de sí mismo se ejecuta igual (sin esperar) y el paso que dependía de él también', async () => {
    const spy = stubSteps();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const files = new Map([['src/pages/Index.tsx', 'x']]);
    const result = await Implementer.execute(PLAN, files, MEMORY);
    expect(spy).toHaveBeenCalledTimes(4);
    expect(result.files.get('src/components/AreasSection.tsx')).toContain('AreasSection');
    expect(result.completedSteps.map((s) => s.order)).toEqual([1, 2, 3, 4]);
    expect(result.skippedSteps).toEqual([]);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('UNEXECUTED STEPS'))).toBe(true);
    // y con Index sin montar, Wyrd lo arma: AreasSection queda montada
    const out = mountOrphanSections({ steps: PLAN, files: result.files });
    expect(out?.files.get('src/pages/Index.tsx')).toContain("import AreasSection from '@/components/AreasSection'");
    expect(out?.files.get('src/pages/Index.tsx')).toContain('<AreasSection />');
  });

  it('un plan sano no pasa por la segunda fase', async () => {
    stubSteps();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const plan = [step(1, 'src/components/A.tsx'), step(2, 'src/components/B.tsx', [1])];
    const result = await Implementer.execute(plan, new Map(), MEMORY);
    expect(result.completedSteps).toHaveLength(2);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('UNEXECUTED STEPS'))).toBe(false);
  });

  it('si el paso forzado falla, el fallo queda en la lista de pasos fallidos (se avisa en el mensaje final)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Implementer as never, 'executeStep' as never).mockImplementation((async (s: BuildStep) => {
      if (s.order === 3) { (Implementer as never as { lastApiFailure: string | null }).lastApiFailure = 'boom'; return null; }
      return section(`S${s.order}`);
    }) as never);
    const result = await Implementer.execute(PLAN, new Map(), MEMORY);
    expect(result.failedSteps.map((f) => f.step.order)).toEqual([3]);
    expect(result.skippedSteps.map((s) => s.order)).toEqual([4]);
  });
});
