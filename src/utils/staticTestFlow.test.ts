import { describe, it, expect, vi } from 'vitest';
import { runTest, reportText, type StepResponse, type TestReport } from './staticTestFlow';
import type { TestBridge, PageSnapshot } from './previewBridge';

const SNAP: PageSnapshot = { path: '/', elements: [], text: '', recorded: [], errors: [] };
const FINISH = (r: Partial<TestReport> = {}): StepResponse => ({ done: true, report: { passed: ['Elegí color'], failed: [], notes: [], missing: [], unverified: [], ...r } });
const CLICK: StepResponse = { action: { kind: 'click', ref: 1, say: 'Elegí Plata' } };

function bridge(over: Partial<TestBridge> = {}): TestBridge {
  return {
    report: () => [], reload: async () => {}, runChecks: async () => [],
    testStart: vi.fn(), testEnd: vi.fn(),
    snapshot: vi.fn(async () => SNAP), act: vi.fn(async () => ({ ok: true, note: 'clicked' })),
    waitReady: vi.fn(async () => true), consumeReady: vi.fn(() => false), ...over,
  };
}
const run = (b: TestBridge, replies: StepResponse[], extra: Partial<Parameters<typeof runTest>[0]> = {}) => {
  const step = vi.fn(async () => replies.shift()!);
  const onStep = vi.fn();
  return { step, onStep, p: runTest({ bridge: b, goal: 'compra', viewport: 'desktop', step, onStep, isStopped: () => false, ...extra }) };
};

describe('runTest', () => {
  it('dos pasos y reporte: una línea por paso, el modo prueba se abre y se cierra', async () => {
    const b = bridge(); const r = run(b, [CLICK, CLICK, FINISH()]);
    const out = await r.p;
    expect(out.result).toBe('passed'); expect(out.steps).toBe(2);
    expect(r.onStep.mock.calls).toEqual([[1, 'Elegí Plata'], [2, 'Elegí Plata']]);
    expect(b.testStart).toHaveBeenCalledTimes(1); expect(b.testEnd).toHaveBeenCalledTimes(1);
    const lastBody = r.step.mock.calls[2][0] as any;
    expect(lastBody.steps).toEqual([{ action: { kind: 'click', ref: 1 }, ok: true, note: 'clicked' }, { action: { kind: 'click', ref: 1 }, ok: true, note: 'clicked' }]);
    expect(lastBody.steps[0].action.say).toBeUndefined();   // «say» es para el usuario, no viaja de vuelta
  });
  it('una medición viaja con su resultado a los pasos siguientes', async () => {
    const layout = { viewport: '390x800', pageOverflowX: true };
    const b = bridge({ act: vi.fn(async () => ({ ok: true, note: 'measured', layout })) });
    const r = run(b, [{ action: { kind: 'measure', say: 'Medí el texto' } }, FINISH()]);
    await r.p;
    expect((r.step.mock.calls[1][0] as any).steps[0]).toEqual({ action: { kind: 'measure' }, ok: true, note: 'measured', layout });
  });
  it('solo cosas que no existen → missing (no failed)', async () => {
    const out = await run(bridge(), [FINISH({ passed: [], missing: ['No hay checkout'] })]).p;
    expect(out.result).toBe('missing'); expect(out.report.missing).toEqual(['No hay checkout']);
  });
  it('fallos en el reporte → failed; Detener → stopped (el servidor recibe stop:true)', async () => {
    const f = run(bridge(), [FINISH({ failed: ['No abre el carrito'] })]);
    expect((await f.p).result).toBe('failed');
    const s = run(bridge(), [FINISH()], { isStopped: () => true });
    expect((await s.p).result).toBe('stopped');
    expect((s.step.mock.calls[0][0] as any).stop).toBe(true);
  });
  it('si el servidor ya cerró por tope (15 pasos), el resultado es limit', async () => {
    const replies: StepResponse[] = [...Array(15).fill(CLICK), FINISH({ complete: false })];
    expect((await run(bridge(), replies).p).result).toBe('limit');
  });
  it('el tiempo corre: elapsedMs viaja y 90 s cuentan como limit', async () => {
    let t = 0; const r = run(bridge(), [CLICK, FINISH({ complete: false })], { now: () => (t += 50_000) });
    const out = await r.p;
    expect((r.step.mock.calls[1][0] as any).elapsedMs).toBeGreaterThan(90_000 - 1);
    expect(out.result).toBe('limit');
  });
  it('la acción navegó a otra página: se espera probe-ready y se vuelve a entrar en modo prueba', async () => {
    const b = bridge({ act: vi.fn(async () => null) });
    const out = await run(b, [CLICK, FINISH()]).p;
    expect(out.result).toBe('passed'); expect(b.waitReady).toHaveBeenCalledWith(10_000); expect(b.testStart).toHaveBeenCalledTimes(2);
  });
  it('si la página nueva no carga en 10 s: termina con «La página no cargó.»', async () => {
    const b = bridge({ act: vi.fn(async () => null), waitReady: vi.fn(async () => false) });
    const out = await run(b, [CLICK, FINISH()]).p;
    expect(out).toMatchObject({ result: 'failed', report: { failed: ['La página no cargó.'] } }); expect(b.testEnd).toHaveBeenCalledTimes(1);
  });
  it('sin descripción al empezar: espera el aviso de la página y reintenta una vez', async () => {
    const snapshot = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(SNAP);
    const out = await run(bridge({ snapshot }), [FINISH()]).p;
    expect(out.result).toBe('passed');
    const never = vi.fn(async () => null);
    expect((await run(bridge({ snapshot: never }), [FINISH()]).p).report.failed).toEqual(['La página no cargó.']);
  });
  it('error del servidor: result error y el modo prueba se cierra', async () => {
    const b = bridge(); const step = vi.fn(async () => { throw new Error('Ya hay una prueba en curso.'); });
    const out = await runTest({ bridge: b, goal: 'x', viewport: 'mobile', step, onStep: vi.fn(), isStopped: () => false });
    expect(out).toMatchObject({ result: 'error', error: 'Ya hay una prueba en curso.' }); expect(b.testEnd).toHaveBeenCalled();
  });
  it('los errores de la página quedan para «Arreglar»', async () => {
    const b = bridge({ snapshot: vi.fn(async () => ({ ...SNAP, errors: ['TypeError: x', 5] })) });
    expect((await run(b, [FINISH({ failed: ['f'] })]).p).pageErrors).toEqual(['TypeError: x']);
  });
});

describe('reportText', () => {
  it('✓ y ✗, notas y aviso de parcial', () => {
    const labels = { title: 'Prueba:', notes: 'Notas:', stopped: '(Detenida)', limit: '(Tope)', missing: 'Eso todavía no está construido.', unverified: 'No pude comprobarlo:' };
    const txt = reportText('compra', { result: 'stopped', steps: 2, pageErrors: [], report: { passed: ['Elegí color'], failed: ['No abre el carrito'], notes: ['No puedo juzgar colores.'], missing: [], unverified: ['Los colores combinan'] } }, labels);
    expect(txt).toBe('Prueba: compra\n✓ Elegí color\n✗ No abre el carrito\nNo pude comprobarlo: Los colores combinan\nNotas: No puedo juzgar colores.\n(Detenida)');
  });
  it('el aviso de límite sale solo si el modelo no pudo concluir; Detener sí lo muestra siempre', () => {
    const labels = { title: 'Prueba:', notes: 'Notas:', stopped: '(Detenida)', limit: '(Tope)', missing: 'x', unverified: 'y' };
    const rep = (complete?: boolean) => ({ passed: ['ok'], failed: [], notes: [], missing: [], unverified: [], ...(complete === undefined ? {} : { complete }) });
    const text = (result: any, complete?: boolean) => reportText('t', { result, steps: 15, pageErrors: [], report: rep(complete) }, labels);
    expect(text('limit', false)).toContain('(Tope)');
    expect(text('passed', true)).not.toContain('(Tope)');
    expect(text('limit', true)).not.toContain('(Tope)');
    expect(text('stopped', true)).toContain('(Detenida)');
  });
  it('llegar a los 15 pasos pero concluir no es «limit»', async () => {
    const replies: StepResponse[] = [...Array(15).fill(CLICK), { done: true, report: { passed: ['ok'], failed: [], notes: [], missing: [], unverified: [], complete: true } }];
    expect((await run(bridge(), replies).p).result).toBe('passed');
    const cut: StepResponse[] = [...Array(15).fill(CLICK), { done: true, report: { passed: ['ok'], failed: [], notes: [], missing: [], unverified: [], complete: false } }];
    expect((await run(bridge(), cut).p).result).toBe('limit');
  });
  it('○ para lo que todavía no existe; con solo eso sale el aviso final; con un fallo real no', () => {
    const labels = { title: 'Prueba:', notes: 'Notas:', stopped: '(Detenida)', limit: '(Tope)', missing: 'Eso todavía no está construido.', unverified: 'No pude comprobarlo:' };
    const only = reportText('compra', { result: 'missing', steps: 1, pageErrors: [], report: { passed: [], failed: [], notes: [], missing: ['No hay checkout'], unverified: [] } }, labels);
    expect(only).toBe('Prueba: compra\n○ No hay checkout\nEso todavía no está construido.');
    const mixed = reportText('compra', { result: 'failed', steps: 1, pageErrors: [], report: { passed: [], failed: ['Botón roto'], notes: [], missing: ['No hay checkout'], unverified: [] } }, labels);
    expect(mixed).not.toContain('todavía no está construido');
  });
});
