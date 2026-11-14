import { describe, it, expect, vi } from 'vitest';
import { editWithChecks, repairMessage, REPAIR_HEADER, type EditResult } from './staticChecksFlow';
import type { PreviewBridge, CheckResult } from './previewBridge';

const CK = [{ type: 'click', selector: '#wy-open' }, { type: 'expectVisible', selector: '.wy-panel' }];
const ok = (): CheckResult[] => CK.map((c) => ({ ...c, ok: true }));
const bad = (): CheckResult[] => [{ ...CK[0], ok: true }, { ...CK[1], ok: false }];
const res = (summary: string, checks?: typeof CK): EditResult => ({ summary, changed: ['index.html'], checks });

function world(runs: (CheckResult[] | null)[], reports: string[][] = [[]]) {
  const bridge: PreviewBridge = {
    report: vi.fn(() => reports[Math.min(reports.length - 1, bridge.reload ? (bridge.reload as any).mock.calls.length : 0)]),
    reload: vi.fn(async () => {}),
    runChecks: vi.fn(async () => runs.shift() ?? null),
  };
  return bridge;
}
const base = (bridge: PreviewBridge | null, edits: EditResult[], enabled = true) => {
  const edit = vi.fn(async () => edits.shift()!);
  return { edit, deps: { enabled, bridge, edit, canRepair: async () => true, sleep: async () => {} } };
};

describe('editWithChecks', () => {
  it('pasa a la primera: una llamada, sin arreglo', async () => {
    const b = world([ok()]); const { edit, deps } = base(b, [res('Listo.', CK)]);
    const r = await editWithChecks('agrega un widget', deps);
    expect(r.outcome).toBe('passed'); expect(edit).toHaveBeenCalledTimes(1);
  });
  it('falla y el arreglo lo resuelve: segunda llamada con el mensaje fijo y las pruebas fallidas', async () => {
    const b = world([bad(), ok()]); const { edit, deps } = base(b, [res('Listo.', CK), res('Corregido.', CK)]);
    const r = await editWithChecks('agrega un widget', deps);
    expect(r.outcome).toBe('repaired'); expect(edit).toHaveBeenCalledTimes(2);
    expect(edit.mock.calls[1][0]).toBe(repairMessage([CK[1]])); expect(edit.mock.calls[1][0].startsWith(REPAIR_HEADER)).toBe(true);
    expect(edit.mock.calls[1][2]).toBe(true);
    expect(r.problems.failed).toEqual([CK[1]]); expect(r.firstSummary).toBe('Listo.'); expect(r.result.summary).toBe('Corregido.');
  });
  it('falla dos veces: no hay tercer intento', async () => {
    const b = world([bad(), bad(), ok()]); const { edit, deps } = base(b, [res('A', CK), res('B', CK), res('C', CK)]);
    const r = await editWithChecks('agrega un widget', deps);
    expect(r.outcome).toBe('failing'); expect(edit).toHaveBeenCalledTimes(2); expect(b.runChecks).toHaveBeenCalledTimes(2);
  });
  it('sin créditos para el arreglo: queda fallando, una sola llamada', async () => {
    const b = world([bad()]); const { edit, deps } = base(b, [res('A', CK)]);
    const r = await editWithChecks('x', { ...deps, canRepair: async () => false });
    expect(r.outcome).toBe('failing'); expect(edit).toHaveBeenCalledTimes(1);
  });
  it('un error nuevo cuenta; uno que ya estaba antes del cambio no', async () => {
    const b = world([ok(), ok()], [['viejo'], ['viejo', 'TypeError: nuevo'], ['viejo']]);
    const { edit, deps } = base(b, [res('A', CK), res('B', CK)]);
    const r = await editWithChecks('x', deps);
    expect(edit.mock.calls[0][1]).toEqual(['viejo']);       // el reporte previo viaja con el retoque
    expect(edit.mock.calls[1][1]).toEqual(['TypeError: nuevo']);
    expect(r.outcome).toBe('repaired');
  });
  it('sin pruebas declaradas (cambio de texto): no se recarga ni se prueba nada', async () => {
    const b = world([]); const { deps } = base(b, [res('Listo.')]);
    const r = await editWithChecks('cambia el título', deps);
    expect(r.outcome).toBe('plain'); expect(b.reload).not.toHaveBeenCalled(); expect(b.runChecks).not.toHaveBeenCalled();
  });
  it('bandera apagada o sin marco: igual que hoy, sin pruebas ni arreglo', async () => {
    const b = world([bad()]);
    const off = base(b, [res('Listo.', CK)], false);
    expect((await editWithChecks('x', off.deps)).outcome).toBe('plain');
    expect(off.edit.mock.calls[0][1]).toEqual([]);
    const noFrame = base(null, [res('Listo.', CK)]);
    expect((await editWithChecks('x', noFrame.deps)).outcome).toBe('plain');
    expect(b.runChecks).not.toHaveBeenCalled();
  });
  it('si el marco no contesta no se hace un arreglo a ciegas', async () => {
    const b = world([null]); const { edit, deps } = base(b, [res('A', CK)]);
    expect((await editWithChecks('x', deps)).outcome).toBe('passed'); expect(edit).toHaveBeenCalledTimes(1);
  });

  // B5: pruebas con `page`
  const PAGED = [{ ...CK[0], page: 'contacto.html' }, { ...CK[1], page: 'contacto.html' }, { type: 'expectExists', selector: 'footer' }];
  function paged(opened: { current: string }, goOk = true) {
    const b = world([[{ ...CK[0], ok: true }, { ...CK[1], ok: true }], [{ type: 'expectExists', selector: 'footer', ok: true }]]);
    b.currentPage = () => opened.current;
    b.goTo = vi.fn(async (p: string) => { if (goOk) opened.current = `/${p}`; return goOk; });
    return b;
  }
  it('navega a la página de la prueba antes de correrla; sin `page` usa la que está abierta (las consecutivas van juntas)', async () => {
    const opened = { current: '/' };
    const b = paged(opened); const { deps } = base(b, [res('Listo.', PAGED)]);
    const r = await editWithChecks('x', deps);
    expect(r.outcome).toBe('passed');
    expect(b.goTo).toHaveBeenCalledTimes(1); expect(b.goTo).toHaveBeenCalledWith('contacto.html');
    expect(b.runChecks).toHaveBeenCalledTimes(2);
    expect((b.runChecks as any).mock.calls[0][0]).toEqual([CK[0], CK[1]]);   // al marco solo viaja type + selector
  });
  it('si ya está en esa página (con o sin barra) no navega', async () => {
    const b = paged({ current: '/contacto.html' }); const { deps } = base(b, [res('Listo.', PAGED)]);
    await editWithChecks('x', deps);
    expect(b.goTo).not.toHaveBeenCalled();
  });
  it('una página que no abre hace fallar sus pruebas, y el arreglo las nombra con su página', async () => {
    const b = paged({ current: '/' }, false);
    (b.runChecks as any).mockImplementation(async () => [{ type: 'expectExists', selector: 'footer', ok: true }]);
    const { edit, deps } = base(b, [res('Listo.', PAGED), res('Otra vez.', PAGED)]);
    const r = await editWithChecks('x', deps);
    expect(r.outcome).toBe('failing');
    expect(edit.mock.calls[1][0]).toContain('- click #wy-open (página contacto.html)');
    expect(edit.mock.calls[1][0]).not.toContain('footer');
    expect(repairMessage([{ type: 'click', selector: 'a' }])).toBe(`${REPAIR_HEADER}\n- click a`);
  });
});
